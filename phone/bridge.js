// CardComp on the phone (docs/mobile-overlay-handoff.md): the page half of the Android app.
// The Android app shows CardComp in a WebView floating over the Whatnot app and injects this file. It plays the
// Chrome extension's part with the same messages (cardcomp-ext-ready, cardcomp-auto, cardcomp-bid-ack ...), posted
// to this window, so index.html and recog/auto-ui.js run unchanged. Native code is reached through the
// `Android` interface (OverlayService.Bridge in android/); native calls back through window.__phone.
// Does nothing without the app (no `Android` object): a phone browser or desktop tab never sees it.
(function () {
  if (!window.Android || window.__phone) return;
  const A = window.Android, P = (window.__phone = {});
  const $ = (s) => document.querySelector(s);
  const toApp = (m) => { try { window.postMessage(m, location.origin); } catch (_) {} };   // same path as the extension's content script
  const cfg = () => { try { return JSON.parse(A.cfg() || "{}") || {}; } catch (_) { return {}; } };
  const log = (o) => { try { A.log(typeof o === "string" ? o : JSON.stringify(o)); } catch (_) {} };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const VER = "0.16.55";          // bridge version (the app's loader runs the live site's copy when it is newer than its own)
  const PHONE_API = 6;          // the native Bridge this needs (OverlayService.NATIVE_API): img, copy, size, collapse
  const PROTO = "0.9.0";        // the extension version the app should treat us as (auto-ui gates the picture match on 0.7+)

  // ---------------------------------------------------------------- the reader (shared with the extension)
  let readerReady = null;
  const gameNow = () => { try { return typeof GAME !== "undefined" && GAME ? GAME : "pkmn"; } catch (_) { return "pkmn"; } };   // the game selected in CardComp picks the reader's prompt
  function loadReader() {
    if (readerReady) return readerReady;
    readerReady = new Promise((res) => {
      if (typeof window.recogRead === "function") return res(true);
      const s = document.createElement("script"); s.src = "extension/recog/recog-read.js";
      s.onload = () => res(typeof window.recogRead === "function"); s.onerror = () => res(false);
      document.head.appendChild(s);
    });
    return readerReady;
  }

  // ---------------------------------------------------------------- state to the app
  function state() {
    const c = cfg(), mode = c.mode === "off" ? "off" : c.mode === "auto" ? "auto" : "manual";   // auto = a read when each lot's timer starts (setup screen)
    toApp({ type: "cardcomp-auto-state", on: mode !== "off", mode, model: c.model || "sonnet", hasKey: !!c.hasKey, ver: PROTO });
  }
  function status() {
    const c = cfg();
    toApp({ type: "cardcomp-status-ack", whatnot: !!c.reader, store: !!c.hasToken });
  }

  // ---------------------------------------------------------------- read now: frame from the screen capture -> model -> cardcomp-auto
  let REQ = 0; const PENDING = {}, FRAMES = new Map();
  // Scan state on the card's border and READ (Derek, 2026-11-30: "border animation or color styling to indicate what's
  // going on; also use the scan button", no status bar taking room): read = fast gold pulse (tiles dimmed until the
  // first names arrive), check = slow gold breathing (an answer is up, the bids work, but the closer read, the picture
  // match or the TCGplayer prices may still change it), done = one green flash, again = red (nothing found: scan again).
  // A tap on READ during a scan drops it and takes a new picture (Derek: "sometimes I tap at the wrong time"); a second
  // tap within 0.7 s is a double tap and counts once. Replies of a dropped scan are ignored (GEN).
  let READING = null;   // {at, phase: "frame" | "model" | "partial", what}
  let GEN = 0;          // the current scan; a dropped scan's late replies carry an older number
  const SCAN = { st: "idle", post: false, until: 0, checks: new Map(), t: 0, err: false };
  // A scan never takes away a card Derek put on the small card himself (Derek, 2026-12-11: "if I scan when I have a card
  // selected, don't deselect it: I might have scanned by accident and already found the right card; sometimes the scan is
  // better"). OWN: his last action on the small card or the search (time, the live lot then); FILL_AT: when a scan's answer
  // last filled the results. KEEP: the card shown when this scan started, kept first while its answers land; ALT: the
  // scan's answer, one tap away on the "scan says" line. Kept only when he acted on it after the last scan's answer and in
  // the same live lot (or between lots, after the last one ended), or within 20 s with no lot: the next lot's card must
  // never keep the last one.
  let OWN = { at: 0, lot: null }, FILL_AT = 0, LOT_END_AT = 0, KEEP = null, ALT = null, ANS = null;
  const keepOn = () => !!(KEEP && KEEP.gen === GEN);
  const readBusy = () => !!READING && Date.now() - READING.at < 25000;
  function readState(on, phase, what) {
    if (on && P.peekHide) P.peekHide();
    if (on && !READING) { window.ZH_LAST = null; SCAN.post = false; SCAN.checks.clear(); SCAN.err = false; }   // a new read: the last Chinese card's view goes
    if (on) READING = Object.assign(READING || { at: Date.now() }, { phase: phase || "frame" }, what ? { what } : {});
    else READING = null;
    paintScan();
  }
  // something that may still change the answer after the reply: k = "zoom" | "pic" | "tcg" | "grace"; ms = longest wait
  const checkOn = (k, ms) => { SCAN.checks.set(k, Date.now() + (ms || 12000)); paintScan(); };
  const checkOff = (k) => { if (SCAN.checks.delete(k)) paintScan(); };
  P.scanState = () => SCAN.st;   // tests
  function scanNow() {
    if (readBusy()) return READING.phase === "partial" || READING.usable ? "check" : "read";
    if (!SCAN.post) return SCAN.st === "again" && Date.now() < SCAN.until ? "again" : "idle";
    for (const [k, t] of SCAN.checks) if (Date.now() > t) SCAN.checks.delete(k);
    if (SCAN.checks.size) return "check";
    SCAN.post = false;   // settled: green when a card is up, red when nothing was found
    const found = !SCAN.err && (cands().length > 0 || zhActive());
    SCAN.until = Date.now() + (found ? 1300 : 8000);
    return found ? "done" : "again";
  }
  function paintScan() {
    let st = scanNow();
    if (st === "done" && Date.now() > SCAN.until) st = "idle";
    const w = wrap();
    if (w) { for (const c of ["sc-read", "sc-check", "sc-done", "sc-again"]) w.classList.toggle(c, c === "sc-" + st);
      const busy = !keepOn() && (st === "read" || (st === "check" && !!READING));   // a kept card stays usable while the scan runs
      w.classList.toggle("reading", busy); w.classList.toggle("partial", busy && st === "check"); }
    if (st !== SCAN.st) {
      SCAN.st = st;
      try { if (typeof A.scan === "function") A.scan(st); else if (typeof A.reading === "function") A.reading(st === "read" || st === "check" && !!READING); } catch (_) {}
    }
    clearTimeout(SCAN.t);
    if (st !== "idle") SCAN.t = setTimeout(paintScan, st === "done" || st === "again" ? Math.max(50, SCAN.until - Date.now()) : 200);
  }
  // tap on a dimmed card while it reads: a shake, nothing sent (the old card's bid would go out)
  P.stillReading = function () {   // the app (APK 0.14+) calls this for a READ tap during a scan: drop it, take a new picture
    if (READING && !READING.second && Date.now() - READING.at < 700) return;   // a double tap: the first one stands (never during the automatic second look: his tap always takes a new picture)
    GEN++;
    for (const k in PENDING) delete PENDING[k];
    if (JOURNAL && !JOURNAL.read && !JOURNAL.err) JOURNAL.err = "cut off by his next tap";   // was a bare "none" file: it looked like a scan that did nothing
    READING = null;
    P.readNow("again");
  };
  function shake() { const w = wrap(); if (!w) return; w.classList.remove("shake"); void w.offsetWidth; w.classList.add("shake"); clearTimeout(shake.t); shake.t = setTimeout(() => w.classList.remove("shake"), 650); }
  P.readNow = function (src) {
    if (readBusy()) { if (src !== "auto") P.stillReading(); return; }   // an automatic read never drops the scan Derek started
    const c = cfg();
    if (c.mode === "off") { toApp({ type: "cardcomp-auto-readack", ok: false, why: "auto is off" }); return; }
    if (!c.hasKey) { toApp({ type: "cardcomp-auto-readack", ok: false, why: "no API key: add it in the CardComp app" }); return; }
    const req = String(++REQ);
    PENDING[req] = { at: Date.now(), src: src === "again" ? "app" : src || "app", gen: GEN };
    readState(true, "frame");
    keepAtScan();
    let r = ""; try { r = A.grab(req); } catch (e) { r = "error: " + e.message; }
    if (r && r !== "ok") { noPicture(PENDING[req], r); delete PENDING[req]; readState(false); toApp({ type: "cardcomp-auto-readack", ok: false, why: r }); }
  };
  // A weak first read gets one fresh picture by itself (Derek, 2026-12-29: "there are some scans that have garbage results, or
  // I know that they scanned at a bad time ... I immediately rescan"). 1,056 phone scans, Dec 22 to 29: 178 came back with no
  // card or the reader under 60% sure; 16 of those had the right card on top; he rescanned 85 of them within 15 s and that
  // rescan was right 41 times. So the weak answer is not the final one: the scan takes a new picture, as his own second tap
  // would, once (the name may still flash while the first read streams in). A card he chose stays kept through it. When
  // the second look finds nothing, or no picture comes, the first read's answer shows after all. Only his own scans (never an automatic read), never after an error, and not when the first read took over
  // 6 s. localStorage cardcomp_retake = "off" turns it off. The journal keeps both: `retook` on the first, src "retake" on the second.
  const RETAKE_CONF = 0.6, RETAKE_MAX_MS = 6000;
  const retakeOn = () => { try { return localStorage.getItem("cardcomp_retake") !== "off"; } catch (_) { return true; } };
  const weakRead = (res) => !!res && !res.error && (!res.read || res.read.card_visible === false || !res.read.name || (res.read.confidence || 0) < RETAKE_CONF);
  function retake(p, res, img, w, h) {
    const req = String(++REQ);
    PENDING[req] = { at: Date.now(), src: "retake", gen: GEN + 1, first: p.at, firstRes: res && res.read && res.read.name ? res : null, firstImg: img, firstW: w, firstH: h };
    let r = ""; try { r = A.grab(req); } catch (e) { r = "error: " + e.message; }
    if (r && r !== "ok") { delete PENDING[req]; return false; }   // no new picture: the first answer shows, as before
    const kept = keepOn();   // the card he chose stays through the second look, as it does through his own rescan
    GEN++;
    if (kept) { KEEP.gen = GEN; ALT = null; try { paintAlerts(); } catch (_) {} }
    for (const k in PENDING) if (k !== req) delete PENDING[k];
    READING = null;
    readState(true, "frame");
    if (READING) READING.second = true;   // his own tap during the second look is never taken for a double tap
    // The first read's early name already filled the list for THIS card, and the second look only takes another picture of it.
    // So the list stays lit and tappable through the second look (Derek, 2027-01-02: "the first result is the correct one but
    // it's still doing some processing so it's grayed out and I can't tap into it"). Never when the list is an older card's
    // (nothing filled since this scan began): that one stays dimmed, so an old card's bid is never sent.
    if (READING && res && res.read && res.read.name && FILL_AT >= p.at && cands().length) { READING.usable = true; paintScan(); }
    return true;
  }
  // the second look found nothing (no card, an error, no picture): the first read's answer is the one that shows
  const retakeEmpty = (res) => !res || !!res.error || !res.read || res.read.card_visible === false || !res.read.name;
  P.frame = function (req, img, w, h) {
    const p = PENDING[req]; delete PENDING[req]; if (!p || p.gen !== GEN) return;
    readState(true, "model");
    runRead(img, w, h, p).catch((e) => { log("read: " + e.message); if (p.gen === GEN) SCAN.err = true; }).finally(() => { if (p.gen === GEN && READING) { SCAN.post = true; SCAN.err = true; readState(false); } });   // ended before a reply (no reader, no key)
  };
  // Android ended the screen capture (an app / screen switch): READ now says "START"; drop any read waiting on a frame
  P.captureLost = function () {
    for (const k in PENDING) delete PENDING[k];
    SCAN.post = false; SCAN.checks.clear(); readState(false);
    NOTE = { txt: "Screen capture ended. Tap START to allow it again.", until: Date.now() + 8000 };
    try { paintStat(); sizeSoon(); setTimeout(() => { paintStat(); sizeSoon(); }, 8100); } catch (e) {}
  };
  P.frameFail = function (req, why) { const p = PENDING[req]; delete PENDING[req]; if (p && p.gen !== GEN) return; 
    if (p && p.src === "retake" && p.firstRes) { runRead(p.firstImg, 0, 0, Object.assign({}, p, { firstOnly: true })).catch(() => {}).finally(() => { if (p.gen === GEN && READING) { SCAN.post = true; readState(false); } }); return; }   // no second picture: the first read's answer shows
    noPicture(p, why || "no frame");
    SCAN.post = true; SCAN.err = true; readState(false); toApp({ type: "cardcomp-auto-readack", ok: false, why: why || "no frame" }); };
  // a tap that got no picture left no trace at all (Derek, 2027-01-01: "I've had some scans not do anything"): journal it
  function noPicture(p, why) { try { if (!p || p.src === "auto") return; journalStart(p, null); JOURNAL.err = "no picture: " + why; journalFlush(); } catch (_) {} }

  // ---------------------------------------------------------------- read journal (Derek, 2026-10-29: "the last few scans
  // on Latios were terrible, take a look", and nothing of them was kept: a read reaches the auction log only as the last
  // read of a lot that got logged). Every read is saved ~25 s later (or when the next read starts) to the private repo:
  // phone-reads/YYYY-MM-DD/HHMMSS-name.json (text only, ~1-2 KB: no picture), what the model read (and the zoomed
  // re-read), what CardComp suggested and listed, the picture match, the card on the small card and the last bid tapped.
  // Needs the GitHub token (same as the log). One file per read: nothing is read back or rewritten.
  let JOURNAL = null;
  // Full frames for two weeks (Derek, 2026-12-21, scan speed: "Yes, prove it first ... phone also saves full scan frames
  // to your private repo for 2 weeks"): a picture-search model is scored on what the phone really saw, and the win
  // pictures are cut with the model's own card box, so they cannot test finding the card. Each read's frame (longest side
  // 1280, ~100 KB) goes beside its journal file under the same name, phone-frames/YYYY-MM-DD/HHMMSS-name.jpg, on the
  // "frames" branch of cardcomp-data, so main (the logs the Sales Tracker reads) does not grow and the branch can be
  // deleted afterwards. Stops by itself at FRAME_UNTIL (a fixed date, never load time).
  let FRAME_UNTIL = Date.parse("2027-02-01T08:00:00Z");   // end of Jan 31, Pacific (was Jan 4; Derek, 2026-12-29: "if we need more data, then lets save more scans")
  let JFRAME = null;
  async function frameSave(img, path, tok) {
    try {
      const bmp = await createImageBitmap(await (await fetch(img)).blob());
      const z = Math.min(1, 1280 / Math.max(bmp.width, bmp.height)), cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(bmp.width * z)); cv.height = Math.max(1, Math.round(bmp.height * z));
      cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
      const content = cv.toDataURL("image/jpeg", 0.8).replace(/^data:image\/\w+;base64,/, "");
      const api = "https://api.github.com/repos/pm-derek/cardcomp-data/", h = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json", "Content-Type": "application/json" };
      const put = () => fetch(api + "contents/" + path, { method: "PUT", headers: h, body: JSON.stringify({ message: "scan frame", branch: "frames", content }) });
      let r = await put();
      if (r.status === 404) {   // the branch does not exist yet: start it from main once, then save
        const m = await fetch(api + "git/ref/heads/main", { headers: h }), sha = m.ok ? ((await m.json()).object || {}).sha : "";
        if (sha) { await fetch(api + "git/refs", { method: "POST", headers: h, body: JSON.stringify({ ref: "refs/heads/frames", sha }) }); r = await put(); }
      }
      if (!r.ok && r.status !== 422) log("scan frame: " + r.status);
    } catch (er) { log("scan frame: " + er.message); }
  }
  // "Wrong results" mark (Derek, 2027-01-01: "a subtle button for when the scan isn't showing correct results so that data can
  // be used. It likely certainly means it's not 1 of the first 3 cards but false negatives can happen"). A small thumbs-down on
  // the picture after his own scan; a tap marks that scan's journal entry (`wrong`: when, the card up, the first 3 listed), a
  // second tap takes it back. Once the entry is saved, the mark goes to phone-wrong/<same name> instead (no take-back).
  // It is a strong hint, not proof. It changes nothing on screen but itself.
  let WRONG = null;
  const wrongShown = () => !!WRONG && Date.now() - WRONG.at < 180000;
  P.wrongTap = function () {
    const w = WRONG; if (!w || (!wrongShown() && !(w.sig && document.querySelector("#phonebar .pkw")))) return;   // the pick row tile outlives the 3 minutes, so it must still work
    let fc = null, top = []; try { fc = focusCard(); top = cands().slice(0, 3).map((c) => c.dataset.id); } catch (_) {}
    const mark = { at: Date.now(), shown: fc ? fc.dataset.id : null, top };
    if (w.e) { w.on = !w.on; if (w.on) w.e.wrong = mark; else delete w.e.wrong; }
    else if (!w.sent && w.path) {
      w.on = w.sent = true;
      let tok = ""; try { tok = A.key("github") || ""; } catch (_) {}
      if (tok) fetch("https://api.github.com/repos/pm-derek/cardcomp-data/contents/" + w.path.replace(/^phone-reads\//, "phone-wrong/"), { method: "PUT", headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json", "Content-Type": "application/json" },
        body: JSON.stringify({ message: "phone scan marked wrong", content: btoa(unescape(encodeURIComponent(JSON.stringify(Object.assign({ v: 1, scan: w.at, read: w.path }, mark))))) }) })
        .then((r) => { if (!r.ok) log("wrong mark: " + r.status); }, (er) => log("wrong mark: " + er.message));
    }
    // the pick row is changed in place: a repaint would put the row back at its start under his thumb (QA, 2027-01-01)
    const pt = document.querySelector("#phonebar .pkw");
    if (pt) { pt.classList.toggle("on", w.on); return; }
    try { paintBar(); } catch (_) {}
  };
  P.wrongState = () => (WRONG ? { at: WRONG.at, on: WRONG.on, sent: WRONG.sent, open: !!WRONG.e, shown: wrongShown() } : null);   // tests
  function journalStart(p, img) {
    journalFlush();
    const e = JOURNAL = { v: 1, at: p.at, src: p.src, seller: SELLER || "", lot: lot ? lot.title : "" }; if (p.first) e.first = p.first;   // text only, no picture (Derek: images eat space)
    JFRAME = Date.now() < FRAME_UNTIL ? { e, img } : null;
    if (img && p.src !== "auto") WRONG = { at: p.at, e, path: "", on: false, sent: false };   // RECOG the "wrong results" mark belongs to his newest scan
    clearTimeout(e.timer); e.timer = setTimeout(() => { if (JOURNAL === e) journalFlush(); }, 25000);
  }
  function journalFlush() {
    const e = JOURNAL; JOURNAL = null; if (!e || e.done) return; e.done = true; clearTimeout(e.timer); delete e.timer; delete e.done;
    try {
      if (e.read && e.read.name && typeof window.autoMatch === "function") {
        const m = window.autoMatch(e.read, { short: e.short || 0, model: e.model || "" });
        e.match = { kind: m.kind, strength: m.strength || null, sug: m.suggestion || null, printing: m.printing || "", note: m.note || "", ids: (m.cards || []).slice(0, 12).map((c) => c.id), pool: (m.pool || []).length };
      }
      const fc = typeof focusCard === "function" ? focusCard() : null;
      e.shown = fc ? fc.dataset.id : null;
      e.picked = typeof PICKED !== "undefined" ? !!PICKED : null;
      if (typeof LAST_TAP !== "undefined" && LAST_TAP && LAST_TAP.at >= e.at) e.tapped = { id: LAST_TAP.id || "", n: LAST_TAP.n || "", cond: LAST_TAP.cond || "", bid: LAST_TAP.bid };
      if (window.ZH_LAST && window.ZH_LAST.at >= e.at) e.zh = { ids: window.ZH_LAST.ids, pick: ZH_PICK || null };
    } catch (_) {}
    let tok = ""; try { tok = A.key("github") || ""; } catch (_) {}
    if (!tok) return;
    const d = new Date(e.at), pad = (n) => String(n).padStart(2, "0");
    const name = ((e.read && e.read.name) || e.err || "none").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 30).replace(/^-|-$/g, "");
    const path = `phone-reads/${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}/${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}-${name || "read"}.json`;
    if (WRONG && WRONG.e === e) { WRONG.path = path; WRONG.e = null; if (e.wrong) WRONG.sent = true; }
    const jf = JFRAME; JFRAME = null;
    if (jf && jf.e === e && e.read && Date.now() < FRAME_UNTIL) frameSave(jf.img, path.replace(/^phone-reads\//, "phone-frames/").replace(/\.json$/, ".jpg"), tok);
    const body = JSON.stringify({ message: "phone read " + (e.read && e.read.name || ""), content: btoa(unescape(encodeURIComponent(JSON.stringify(e)))) });
    fetch("https://api.github.com/repos/pm-derek/cardcomp-data/contents/" + path, { method: "PUT", headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json", "Content-Type": "application/json" }, body })
      .then((r) => { if (!r.ok) log("read journal: " + r.status); }, (er) => log("read journal: " + er.message));
  }
  P.journalNow = journalFlush; P.frameUntil = (t) => (t === undefined ? FRAME_UNTIL : (FRAME_UNTIL = t));   // tests

  // ---------------------------------------------------------------- scan pictures on wins (Derek, 2026-12-15: "i want to
  // see the image of what was scanned, the text doesnt help"). The journal keeps text only (images eat space), so a small
  // picture of the card (the model's box plus a margin, 420 px tall, ~25 KB) is cut from each read and kept in memory for
  // 20 min; when a lot ends as Derek's win the newest one taken during it is saved to the private repo,
  // scan-pics/YYYY-MM-DD/<lot start ms>-<seller>.jpg, where the desktop's Confirm wins screen shows it (extension/scanpics.js).
  const CROPS = [];   // {at, b64}
  async function cropKeep(img, box, at) {
    try {
      const bmp = await createImageBitmap(await (await fetch(img)).blob());
      let l = 0, t = 0, r = 1000, b = 1000;
      if (Array.isArray(box) && box.length === 4) {
        const v = box.map((x) => Math.max(0, Math.min(1000, +x || 0)));
        if (v[2] - v[0] >= 30 && v[3] - v[1] >= 30) { const mx = (v[2] - v[0]) * 0.06, my = (v[3] - v[1]) * 0.06; l = Math.max(0, v[0] - mx); t = Math.max(0, v[1] - my); r = Math.min(1000, v[2] + mx); b = Math.min(1000, v[3] + my); }
      }
      const sx = l / 1000 * bmp.width, sy = t / 1000 * bmp.height, sw = (r - l) / 1000 * bmp.width, sh = (b - t) / 1000 * bmp.height;
      const z = Math.min(1, 420 / sh), cv = document.createElement("canvas");
      cv.width = Math.max(1, Math.round(sw * z)); cv.height = Math.max(1, Math.round(sh * z));
      cv.getContext("2d").drawImage(bmp, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
      CROPS.push({ at, b64: cv.toDataURL("image/jpeg", 0.78).replace(/^data:image\/\w+;base64,/, "") });
      while (CROPS.length && (CROPS.length > 8 || Date.now() - CROPS[0].at > 20 * 60e3)) CROPS.shift();
    } catch (e) { log("scan picture: " + e.message); }
  }
  function cropSave(rec) {
    if (!rec || !rec.me || !rec.sold || !(rec.startedAt > 0)) return null;
    const c = CROPS.filter((x) => x.at >= rec.startedAt - 120000 && x.at <= (rec.at || Date.now()) + 5000).pop(); if (!c) return null;
    let tok = ""; try { tok = A.key("github") || ""; } catch (_) {}
    if (!tok) return null;
    const d = new Date(rec.startedAt), pad = (n) => String(n).padStart(2, "0");
    const slug = String(rec.seller || "").toLowerCase().replace(/[^a-z0-9_]+/g, "-").slice(0, 40).replace(/^-|-$/g, "") || "seller";
    const path = `scan-pics/${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}/${rec.startedAt}-${slug}.jpg`;
    fetch("https://api.github.com/repos/pm-derek/cardcomp-data/contents/" + path, { method: "PUT", headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json", "Content-Type": "application/json" }, body: JSON.stringify({ message: "scan picture " + (rec.seller || ""), content: c.b64 }) })
      .then((r) => { if (!r.ok && r.status !== 422) log("scan picture: " + r.status); }, (er) => log("scan picture: " + er.message));
    return path;
  }
  P.cropSave = cropSave; P.crops = () => CROPS.length;   // tests

  // Picture fingerprints (recog/pic/picmodel.js, Derek 2026-12-22: "95% accuracy below 2 seconds"): a small model picks the
  // printing among the cards the reading named, so the second, enlarged read is not needed. Off: localStorage
  // cardcomp_picmodel = "off" ("fast pick" on the full view's status line). Not loaded, no box, or a card with no
  // fingerprint yet: the scan runs as before (imgmatch.js, with the second read).
  const pmWanted = () => { try { return localStorage.getItem("cardcomp_picmodel") !== "off"; } catch (_) { return true; } };
  const pmOn = () => pmWanted() && typeof PM !== "undefined" && PM.ready;
  let pmStarted = null, pmDone = false; const PM_NEW = 12;
  function pmLoad() {
    if (pmStarted || !pmWanted()) return pmStarted;
    pmStarted = new Promise((res) => {
      const go = () => PM.load("recog/pic/").then((ok) => { log(ok ? { picmodel: "ready", cards: PM.n, ms: PM.loadMs } : "picture fingerprints: " + PM.err); pmDone = true; res(ok); pmPaint(); });
      if (typeof PM !== "undefined") return go();
      const sc = document.createElement("script"); sc.src = "recog/pic/picmodel.js";
      sc.onload = go; sc.onerror = () => { log("picture fingerprints: picmodel.js did not load"); pmDone = true; res(false); pmPaint(); };
      document.head.appendChild(sc);
    });
    return pmStarted;
  }
  // the switch: one line under the results in the full view (below everything, so nothing moves when it changes)
  const pmFailed = () => pmWanted() && pmDone && !pmOn();
  function pmPaint() {
    const r = document.getElementById("results"); if (!r) return;
    let el = document.getElementById("phonepm");
    if (!el) {
      el = document.createElement("div"); el.id = "phonepm";
      el.style.cssText = "margin:14px 10px 18px;font-size:12px;color:var(--dim)";
      el.onclick = (e) => { const a = e.target.closest("a"); if (!a) return; e.preventDefault(); e.stopPropagation();
        // "copy screen": the app's screen dump, started from the panel. The notification's button ran with the shade down,
        // so it captured the shade and nothing of Whatnot (Derek, 2027-01-01). Goes to his clipboard only, nothing is sent.
        if (a.classList.contains("pmdump")) { try { A.dump(); } catch (_) {} a.textContent = "copied: paste it to Claude"; setTimeout(() => { a.textContent = "copy screen"; }, 4000); return; }
        if (pmFailed()) { pmStarted = null; pmDone = false; if (typeof PM !== "undefined") { PM.loading = null; PM.err = ""; } }   // try the download again
        else { try { localStorage.setItem("cardcomp_picmodel", pmWanted() ? "off" : "on"); } catch (_) {} }
        pmLoad(); pmPaint(); };
      r.insertAdjacentElement("afterend", el);
    }
    const show = MODE === "list" ? "" : "none"; if (el.style.display !== show) el.style.display = show;
    const st = !pmWanted() ? "off" : pmOn() ? "on" : pmFailed() ? "did not load" : "loading";
    const html = `scan fast pick: <a class="pmsw" href="#" style="color:var(--blue);padding:8px 4px">${st}</a> <span>${st === "on" ? "one read, the picture picks the printing · tap to turn off" : st === "off" ? "scans read twice, as before · tap to turn on" : st === "loading" ? "scans read twice until it is ready" : "scans read twice, as before · tap to try again"}</span>` + (typeof A.dump === "function" ? `<br><a class="pmdump" href="#" style="color:var(--dim);padding:8px 4px;display:inline-block">copy screen</a>` : "");
    if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
  }
  P.pm = () => ({ wanted: pmWanted(), on: pmOn(), err: typeof PM !== "undefined" ? PM.err : "" }); P.pmLoad = pmLoad;   // tests
  // the reading has candidates the fingerprints can choose from: then the enlarged second read adds nothing (299 saved
  // scans, 2026-12-22: 94% right with one read + fingerprints, 91% as before). A name the catalog does not have still gets it.
  function pmCovers(r, short, model) {
    if (!pmOn() || typeof window.autoMatch !== "function") return false;
    try {
      const m = window.autoMatch(r, { short: short || 0, model: model || "" });
      if (!m || m.kind === "none" || m.kind === "foreign" || m.kind === "sealed") return false;
      const pool = (m.pool || m.cards || []).slice(0, 80);
      return pool.some((c) => c.pid && PM.has(c.pid)) && pool.every((c) => c.pid) && pool.filter((c) => !PM.known(c.pid)).length <= PM_NEW;   // a few cards newer than the fingerprint file are learned from their photos
    } catch (_) { return false; }
  }

  async function runRead(img, w, h, p) {
    journalStart(p, img);
    const je = JOURNAL; je.fkey = String(p.src === "auto" && lot ? lot.startedAt : p.at);
    P.lastFrame = img;   // "frame" on the status line shows what was read
    const fr0 = { img, box: null, at: Date.now() };
    FRAMES.set(String(p.src === "auto" && lot ? lot.startedAt : p.at), fr0);   // the picture match ranks this frame (box once the reply names it)
    for (const [k, f] of FRAMES) if (Date.now() - f.at > 5 * 60e3) FRAMES.delete(k);
    const c = cfg(), modelKey = c.model || "sonnet", key = p.at;   // keyed by press time, like the extension's read now
    const auto = p.src === "auto", lk = auto && lot ? lot.startedAt : key;   // an automatic read belongs to its lot (auto-ui keys readings by lot)
    const head = { type: "cardcomp-auto", key: lk, n: 1, capAt: key, title: auto && lot ? lot.title : "", seller: auto ? SELLER : "", pre: false, manual: !auto };
    if (!(await loadReader())) { toApp(Object.assign(head, { error: "reader not loaded (extension/recog/recog-read.js)" })); return; }
    if (typeof IM !== "undefined" && !fr0.pxP) fr0.pxP = IM.load(img).then((px) => (fr0.px = px), () => null);   // decode the frame for the picture match while the model reads
    let apiKey = ""; try { apiKey = A.key("anthropic") || ""; } catch (_) {}
    if (!apiKey) { toApp(Object.assign(head, { error: "no API key: add it in the CardComp app" })); return; }
    let short = Math.min(w || 0, h || 0);
    const mine = () => p.gen === GEN;   // a newer scan replaced this one: its replies go nowhere
    let res = p.firstOnly ? { error: "no picture" } : await recogRead(img, modelKey, apiKey, (read, ms) => {
      if (!mine()) return;
      if (read && read.name) { readState(true, "partial", read.name + (read.number ? " " + read.number + (read.total ? "/" + read.total : "") : "")); warmPhotos(read); }
      toApp(Object.assign({}, head, { partial: true, read, ms, model: RECOG_MODELS[modelKey] || "", short }));
    }, gameNow());
    if (!mine()) { if (je) Object.assign(je, { read: res.read || null, err: "replaced by a new scan" }); return; }
    if (p.src === "retake" && p.firstRes && retakeEmpty(res)) {   // nothing better the second time: back to the first read, on its own picture
      if (je) je.usedFirst = { read: res.read || null, err: res.error || "" };
      res = p.firstRes; img = p.firstImg || img; short = Math.min(p.firstW || 0, p.firstH || 0) || short; fr0.img = img; fr0.px = null; fr0.pxP = null; fr0.bmp = null;
      if (typeof IM !== "undefined") fr0.pxP = IM.load(img).then((px) => (fr0.px = px), () => null);
    }
    if (res.read && Array.isArray(res.read.box)) { const f = FRAMES.get(String(lk)); if (f) f.box = res.read.box; }   // before the app asks for the picture match
    // where the streamer shows cards: the panel never moves itself into that area (app Bridge 9, the floor)
    if (res.read && res.read.card_visible !== false && Array.isArray(res.read.box) && res.read.box.length === 4 && napi() >= 9) { try { A.cardBox(JSON.stringify(res.read.box)); } catch (_) {} }
    if (!auto && p.src !== "retake" && weakRead(res) && retakeOn() && Date.now() - p.at < RETAKE_MAX_MS) {   // a bad moment: look again, once
      log({ read: res.read || null, ms: res.ms, src: p.src, retake: true });
      if (je) Object.assign(je, { read: res.read || null, err: "", model: res.model || modelKey, ms: res.ms || 0, hedged: res.hedged || "", short, tap2reply: Date.now() - p.at, retook: true });
      if (retake(p, res, img, w, h)) return;
      if (je) je.retook = "no picture";
    }
    if (res.error || !res.read || res.read.card_visible === false || !res.read.name) SCAN.err = true;
    toApp(Object.assign({}, head, { read: res.read || null, error: res.error || "", model: res.model || "", ms: res.ms || 0, cost: res.cost || 0, short }));
    log({ read: res.read || null, error: res.error || "", ms: res.ms, cost: res.cost, src: p.src });
    if (res.read && res.read.name && res.read.card_visible !== false && mine()) cropKeep(img, res.read.box, p.at);   // a picture for the win, if this lot becomes one
    if (je) Object.assign(je, { read: res.read || null, err: res.error || "", model: res.model || modelKey, ms: res.ms || 0, hedged: res.hedged || "", short, tap2reply: Date.now() - p.at });
    const r = res.read, zoomWas = r && r.card_visible !== false && r.name && r.item !== "sealed" && (!r.number || (r.confidence || 0) < 0.7) && Array.isArray(r.box) && r.box.length === 4;
    const fast = !!(zoomWas && pmCovers(r, short, res.model || modelKey)), zoomIt = zoomWas && !fast;   // fingerprints pick the printing: no second read
    if (je && fast) je.fast = true;
    checkOn("grace", 700);   // the app asks for the picture match and the prices right after the reply
    const zoomRead = async () => {
      let zc = null; try { zc = await zoom(img, r.box); } catch (e) { log("zoom: " + e.message); }
      if (zc && mine()) {
        const zr = await recogRead(zc.img, modelKey, apiKey, null, gameNow());
        if (zr.read && mine()) toApp(Object.assign({}, head, { zoom: zc.z, read: zr.read, error: "", model: zr.model || "", ms: zr.ms || 0, cost: zr.cost || 0, short }));
        if (je) je.zoom = { z: zc.z, read: zr.read || null, err: zr.error || "" };
      }
      if (mine()) checkOff("zoom");
    };
    if (zoomIt) checkOn("zoom", 15000);
    if (fast) fr0.zoomLater = () => { if (!mine()) return; if (je) je.fast = "fell back"; checkOn("zoom", 15000); zoomRead(); };   // the fingerprints gave no answer after all: the second read runs
    SCAN.post = true; readState(false);
    if (!auto || MODE === "card") setMode("card", true);   // the compact card shows the best guess (an automatic read never closes the full view)
    // no number read, or unsure: read the enlarged card from the same frame (CardComp keeps it only if it ranks higher)
    if (zoomIt) await zoomRead();
  }
  // the card box (thousandths) plus a 12% margin, enlarged to ~1400 px (at most 3x)
  function zoom(src, box) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => {
        const W = im.naturalWidth, H = im.naturalHeight;
        let x0 = box[0] / 1000 * W, y0 = box[1] / 1000 * H, x1 = box[2] / 1000 * W, y1 = box[3] / 1000 * H;
        const mw = (x1 - x0) * 0.12, mh = (y1 - y0) * 0.12;
        x0 = Math.max(0, x0 - mw); y0 = Math.max(0, y0 - mh); x1 = Math.min(W, x1 + mw); y1 = Math.min(H, y1 + mh);
        const cw = x1 - x0, ch = y1 - y0;
        if (cw < 40 || ch < 40 || cw * ch > W * H * 0.8) return res(null);   // no box, or the whole frame already
        const z = Math.min(3, 1400 / Math.max(cw, ch));
        if (z < 1.3) return res(null);
        const c = document.createElement("canvas"); c.width = Math.round(cw * z); c.height = Math.round(ch * z);
        c.getContext("2d").drawImage(im, x0, y0, cw, ch, 0, 0, c.width, c.height);
        res({ img: c.toDataURL("image/jpeg", 0.88), z: Math.round(z * 10) / 10, w: c.width, h: c.height });
      };
      im.onerror = () => rej(new Error("frame unreadable")); im.src = src;
    });
  }

  // ---------------------------------------------------------------- the extension's own files, run in the page
  // store.js (auction log + verified prices to GitHub) and tcgfast.js (every condition from TCGplayer's data services)
  // need only a token lookup and fetch: given a stand-in for each, they run unchanged. Source: the live site's copy,
  // else the one built into the APK.
  async function extFile(name, path) {
    try { const r = await fetch(path + "?t=" + Date.now(), { cache: "no-store" }); if (r.ok) return await r.text(); } catch (_) {}
    try { return A.asset(name) || ""; } catch (_) { return ""; }
  }
  const tokenShim = { storage: { local: { get: (k, cb) => { let t = ""; try { t = A.key("github") || ""; } catch (_) {} cb({ ghToken: t }); }, set: () => {} } } };
  let STORE = null;
  const storeReady = extFile("store.js", "extension/store.js").then((src) => {
    if (!src) return null;
    try { STORE = new Function("chrome", src + "\n;return { queue, queueLog, readLog, editLog, pruneLog, test };")(tokenShim); } catch (e) { log("store.js: " + e.message); }
    return STORE;
  });
  // fetch through the app for TCGplayer (its services allow no cross-origin page)
  const HTTPQ = {}; let HTTPN = 0;
  P.http = function (req, status, body) { const f = HTTPQ[req]; delete HTTPQ[req]; if (f) f(status, body); };
  const nativeFetch = (url, opt) => new Promise((res, rej) => {
    const r = "h" + (++HTTPN), o = opt || {};
    HTTPQ[r] = (status, body) => status ? res({ ok: status >= 200 && status < 300, status, json: async () => JSON.parse(body), text: async () => body }) : rej(new Error(new URL(url).host + " unreachable"));
    try { A.http(r, o.method || "GET", String(url), o.body || ""); } catch (e) { delete HTTPQ[r]; rej(e); }
  });
  let TCGFAST = null;
  const fastReady = extFile("tcgfast.js", "extension/tcgfast.js").then((src) => {
    if (!src) return null;
    try { TCGFAST = new Function("fetch", src + "\n;return tcgFast;")(nativeFetch); } catch (e) { log("tcgfast.js: " + e.message); }
    return TCGFAST;
  });

  // ---------------------------------------------------------------- the lot reader (the phone twin of extension/whatnot.js)
  // The app's screen reader sends every text on Whatnot's screen with its bounds (__phone.screen). readLotPhone turns
  // that into the same lot state whatnot.js reads from the web page, and the state machine below is whatnot.js's
  // lotTick / endLot, unchanged apart from its input: same cardcomp-lot / cardcomp-lot-end messages, so the app's lot
  // strip, tap labels, stats, haul and the auction log work as on desktop.
  // Android layout (Derek's screenshots, 2026-10-23): seller top left, viewers top right; lot card above the buttons:
  // title "Card on screen #141", condition "Mint", "$0.38 Shipping + Taxes", price "$4" right with "00:01" or "Sold";
  // "X is winning!" / "X won!" above it; buttons "Custom" + "Bid $5" or "Awaiting Next Item"; Custom sheet: title,
  // "$9 +Ship/Tax", timer, − $10 +, "Submit Max Bid"; end screen "X" + "Won the auction!".
  const LRX = {
    money: /^\$\s?([\d,]+(?:\.\d{2})?)$/, timer: /^\d{1,2}:\d{2}$/, ship: /\$([\d.]+)\s*shipping/i, free: /^free shipping/i,
    win: /^(\S+)\s+is\s+winning!?$/i, winTail: /^is\s+winning!?$/i, me: /you(?:'re| are)\s+winning/i, next: /^bid:?\s*\$([\d,]+)/i,
    sold1: /^(\S+)\s+won!?$/i, wonTail: /^won!?$/i, auction: /^won the auction!?$/i, meWon: /^you won/i, joinedTail: /^joined\b/i,
    skip: /shipping|\bbids?$|^\$\s?[\d,.]+$|^\d{1,2}:\d{2}$|winning|won!?$|won the auction|^you won|^sold$|^qty\.|^bid\b|^custom$|^follow(ing)?$|^awaiting next item|^pre-bid|^max bid|^set max|^submit max|^say something|^\+ship|^earn more|^check here|^share$|^clip$|^boost$|^more$|^wallet$|^shop$|^giveaway$|^entries$|^show notes$|joined|^open features menu|keyboard|does not support images/i
  };
  const NOT_NAME = /^(entries|giveaway|follow|following|custom|chat|watching|shop|bid|bids|sold|winning|won|joined|pre-bid|products|more|boost|clip|share|wallet)$/i;
  const userLike = (s) => /^[A-Za-z0-9_.-]{2,32}$/.test(s || "") && /[A-Za-z]/.test(s) && !NOT_NAME.test(s);
  const COND_TXT = { "near mint": "NM", "lightly played": "LP", "moderately played": "MP", "heavily played": "HP", "damaged": "DMG", "mint": "NM", "new": "NM" };
  // Never learned on the phone (2026-10-31 audit): Derek's own wins show only "You won!" with no name beside it, so the
  // first screen with "you won" and someone's "X won!" stored X as Derek (goldenboyztcg, 10-29: ~12 of their wins logged
  // as his). "You won" / "You're winning" already mean Derek; a name is only matched when the app's settings carry one.
  let ME = ""; try { ME = String(cfg().wnUser || "").toLowerCase(); localStorage.removeItem("cardcomp_wn_user"); } catch (_) {}
  const isMe = (u) => !!ME && String(u || "").trim().toLowerCase() === ME;
  const members = new Map();
  // Condition by its first word (2026-10-31 audit: "Light Played • Card" on 114 lots, 79 desktop + 35 phone, was not in
  // COND_TXT, so the condition was blank and priced as NM). Whatnot spells it Light / Lightly, Moderately, Heavily.
  const COND_WORD = { light: "LP", lightly: "LP", moderate: "MP", moderately: "MP", heavy: "HP", heavily: "HP", damaged: "DMG" };   // "Mint" / "New" stay exact (COND_TXT): "New without box" is not a card
  function condOf(sub) {
    const s = (String(sub || "").split(/[·∙•|]/)[0] || "").trim().toLowerCase();
    if (COND_TXT[s]) return COND_TXT[s];
    const w = s.split(/\s+/);
    if (w.length > 3) return "";   // a description, not a condition
    if (w[0] === "near" && w[1] === "mint") return "NM";
    return COND_WORD[w[0]] || "";
  }
  // Timers: sudden death renders "💀 00:14" / "00:12 💀" (43+ dumps); only digits and a colon, no letters around them
  const timerOf = (t) => { const m = /^[^\p{L}\p{N}]*(\d{1,2}:\d{2})[^\p{L}\p{N}]*$/u.exec(t || ""); return m ? m[1] : ""; };
  // the Custom sheet's own lines ("What is Max Bid?" was logged as the condition line of 4 lots, "+1s" / "+0s" of others)
  const SHEET_TXT = /^what is max bid\??$|^when on, we'll|^\+\d+s$/i;
  function seen(user, how) { const m = members.get(user) || { first: Date.now(), last: 0, joins: 0, leads: 0, chats: 0, lastJoin: 0 }; m.last = Date.now(); if (how === "joins") { if (Date.now() - m.lastJoin < 5 * 60e3) { members.set(user, m); return; } m.lastJoin = Date.now(); } m[how] = (m[how] || 0) + 1; members.set(user, m); }
  function roomSnapshot() { const cut = Date.now() - 30 * 60000, out = {}; for (const [u, m] of members) if (m.last >= cut) out[u] = { leads: m.leads, joins: m.joins, min: Math.round((Date.now() - m.first) / 60000), ago: Math.round((Date.now() - m.last) / 60000) }; return out; }
  let SELLER = "";
  function readLotPhone(items, W, H) {
    const it = items.filter((x) => x.t).sort((a, b) => a.y - b.y || a.l - b.l);
    const st = { title: "", sub: "", cond: "", cur: null, next: null, bids: null, timer: "", lead: "", me: false, ship: null, sold: "", ended: false, waiting: false, seller: "", url: "whatnot-app", viewers: null, giveaway: null };
    const sameRow = (a, b) => b && Math.abs((a.y + a.b) / 2 - (b.y + b.b) / 2) < Math.max(a.b - a.y, b.b - b.y) * 0.8;
    const above = (a, b) => b && b.b <= a.y + 4 && a.y - b.b < (a.b - a.y) * 1.6 && Math.abs(a.l - b.l) < W * 0.25;   // b sits right above a
    // seller: the first name-like text in the header; viewers: a bare number top right
    for (const x of it) {
      if (x.y > H * 0.11) break;
      if (!st.seller && x.l < W * 0.6 && userLike(x.t)) st.seller = x.t;
      if (st.viewers == null && x.l > W * 0.6 && /^\d{1,6}$/.test(x.t)) st.viewers = +x.t;
    }
    if (st.seller) SELLER = st.seller; else st.seller = SELLER;
    st.url = "whatnot-app/" + (st.seller || "");
    // the button row (or the Custom sheet's Submit) anchors the lot card above it
    const sheet = it.find((x) => /^submit (max |exact )?bid$/i.test(x.t));   // "Submit Exact Bid" when the sheet's Max Bid switch is off
    const btn = it.filter((x) => x.y > H * 0.55 && (/^custom$/i.test(x.t) || LRX.next.test(x.t) || /^awaiting next item$/i.test(x.t) || /^max bid added/i.test(x.t)));
    const anchorY = sheet ? sheet.y : btn.length ? Math.min(...btn.map((x) => x.y)) : H * 0.94;
    const say = it.find((x) => /^say something/i.test(x.t));
    let topY = sheet ? anchorY - H * 0.36 : anchorY - H * 0.2;
    if (say && !sheet && say.b < anchorY) topY = Math.max(topY, say.b - 2);   // chat lines sit above the chat box: never a title
    const blk = it.filter((x) => x.y >= topY && x.b <= anchorY + 2);
    const leadRow = blk.filter((x) => /winning!?$|won!?$/i.test(x.t));   // "X is winning!" / "X won!" line: its name is not a title
    const texts = [];
    for (const x of blk) {
      let m;
      if (LRX.money.test(x.t) && x.l > W * 0.62) { if (st.cur == null) st.cur = parseFloat(LRX.money.exec(x.t)[1].replace(/,/g, "")); }
      else if (timerOf(x.t)) st.timer = timerOf(x.t);
      else if ((m = LRX.ship.exec(x.t))) st.ship = parseFloat(m[1]);
      else if (LRX.free.test(x.t)) st.ship = 0;
      else if (/^sold$/i.test(x.t)) st.ended = true;
      else if (x.l < W * 0.62 && x.t.length > 1 && x.t.length < 120 && /[A-Za-z0-9]/.test(x.t) && !LRX.skip.test(x.t) && !SHEET_TXT.test(x.t) && !leadRow.some((w) => w === x || sameRow(x, w))) texts.push(x.t);
    }
    st.title = texts[0] || ""; st.sub = texts[1] || "";
    st.cond = condOf(st.sub);
    let wonBy = "", meWon = false, wonUser = "";
    for (let i = 0; i < it.length; i++) {
      const x = it[i], t = x.t; let m;
      const left = it.slice(Math.max(0, i - 3), i).reverse().find((p) => sameRow(x, p) && p.r <= x.l + 8);   // the name beside it, same line
      const up = it.slice(Math.max(0, i - 4), i).reverse().find((p) => above(x, p));                         // the line right above
      if (LRX.me.test(t)) { st.me = true; st.meLead = true; }   // "You're winning!": Derek leads (not "You won!", which only says he won)
      else if (LRX.meWon.test(t)) { meWon = true; st.me = true; }   // before "X won!": "You won" is not a user named You
      else if ((m = LRX.win.exec(t)) && userLike(m[1])) st.lead = m[1];
      else if (LRX.winTail.test(t) && left && userLike(left.t)) st.lead = left.t;
      else if (LRX.auction.test(t) && up && userLike(up.t)) { wonBy = up.t; wonUser = up.t; }       // "caydenarterbury" / "Won the auction!"
      else if (LRX.wonTail.test(t) && left && userLike(left.t)) { wonBy = left.t; wonUser = left.t; }   // "caydenarterbury" + "won!"
      else if ((m = LRX.sold1.exec(t)) && userLike(m[1])) { wonBy = m[1]; wonUser = m[1]; }            // "caydenarterbury won!"
      else if (/^awaiting next item$/i.test(t)) st.waiting = true;
      else if ((m = /^max bid added:?\s*\$([\d,]+)/i.exec(t))) st.placedMax = +m[1].replace(/,/g, "");
      else if ((m = LRX.next.exec(t))) st.next = parseFloat(m[1].replace(/,/g, ""));
      else if (LRX.joinedTail.test(t) && up && userLike(up.t)) seen(up.t, "joins");              // "turtle_hawk" / "joined 👋"
      else if (/^entries$/i.test(t) && up && /^\d{1,6}$/.test(up.t)) st.giveaway = +up.t;
      else if (/^entries$/i.test(t) && left && /^\d{1,6}$/.test(left.t)) st.giveaway = +left.t;
    }
    if (isMe(st.lead)) st.me = true;
    if (meWon) wonBy = "me";
    if (wonBy || st.ended) { st.ended = true; st.sold = (wonBy && wonBy !== "me" && isMe(wonBy)) ? "me" : (wonBy || "?"); if (st.sold === "me") st.me = true; }
    return st;
  }
  // ---- extension/whatnot.js lotTick / endLot, input swapped (keep in step with that file)
  let lotLast = "", lot = null, lotLastState = null;
  const sendApp = (m) => toApp(m);
  let prevEnd = null;
  function endLot(st) {
    if (!lot || lot.ended) return;
    lot.ended = true; LOT_END_AT = Date.now(); KEEP = ALT = null; setTimeout(() => { try { paintBar(); } catch (_) {} }, 0);
    for (const ms of [450, 90e3 + 100]) setTimeout(() => { try { paintBar(); } catch (_) {} }, ms);   // pre-bid buttons on, then off
    // a sold screen that flickers (or comes back after the app is switched away and back) can restart the same lot; with
    // no bid seen since and the same price, it is that lot again. 3 min: domvault_card 2026-10-29 logged "#200 $4" twice
    // 90 s apart, and "#205 $20" three times
    const ghost = prevEnd && prevEnd.title === lot.title && prevEnd.final === st.cur && !lot.hist.length && lot.startedAt - prevEnd.at < 180000;
    if ((st.cur == null && st.bids == null) || ghost) { sendApp({ type: "cardcomp-lot-end", rec: { empty: true, at: Date.now() } }); return; }
    prevEnd = { title: lot.title, final: st.cur, at: Date.now() };
    sendApp({ type: "cardcomp-lot-end", rec: {
      v: 3, src: "phone", title: lot.title, sub: st.sub || lot.sub, sellerCond: st.cond || lot.cond, start: lot.start, final: st.cur, bids: st.bids,
      winner: !st.ended ? "" : st.sold && st.sold !== "me" && st.sold !== "?" ? st.sold : (st.me ? "me" : (st.lead || lot.lastLead || "")), me: !!st.ended && !!(st.me || st.sold === "me"),
      sold: !!st.ended, iLed: lot.iLed, placedMax: lot.placedMax != null ? lot.placedMax : null,
      leaders: [...lot.leaders], hist: lot.hist,
      ship: st.ship, seller: st.seller, url: st.url, viewers: st.viewers, viewers0: lot.viewers0, giveaway: st.giveaway,
      room: roomSnapshot(), startedAt: lot.startedAt, at: endAt(st), hour: new Date(endAt(st)).getHours(), dow: new Date(endAt(st)).getDay(),
      seenSold: !lot.live || undefined   // first seen on its end screen: the app keeps "me" only with a sign Derek bid
    } });
    if (lot.live || lot.iLed || lot.placedMax != null) cropSave({ me: !!st.ended && !!(st.me || st.sold === "me"), sold: !!st.ended, startedAt: lot.startedAt, at: endAt(st), seller: st.seller });
  }
  // No "Sold" / "won!" seen (Derek switched streams, left the app, or the title changed first): who won is unknown, so the
  // row says no winner and not his (sold:false), and ends when the lot was last on screen, not when he came back (2026-10-31
  // audit: 30 phone rows carried the last leader as winner; one ran 35 min).
  const endAt = (st) => (st.ended || !lot.seenAt ? Date.now() : lot.seenAt);
  // A new title on a live lot counts only once it has held HOLD_MS (2026-10-31 audit: opening the Custom sheet gave one read
  // another title, which ended the lot unsold and started a new one; the old title came back and renamed it, so 8 lots were
  // logged twice, the tap on the unsold half, the win with no card: domvault_card #83, rudeboi75404 #110). Reads during the
  // wait are dropped, so a short-lived title never touches the lot. A Sold screen counts at once.
  const HOLD_MS = 1000;
  let titleWait = null;   // {t, at}
  function titleHeld(st) {
    if (!lot || lot.ended || st.sold || !st.title || st.title === lot.title) { titleWait = null; return true; }
    if (!titleWait || titleWait.t !== st.title) titleWait = { t: st.title, at: Date.now() };
    if (Date.now() - titleWait.at < HOLD_MS) return false;
    titleWait = null; return true;
  }
  const secs = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : null; };
  function lotTick(st) {
    if (!titleHeld(st)) return;
    const tSec = secs(st.timer);
    const lkey = st.title || (lot ? lot.title : ((st.cur != null || st.bids != null) ? "(untitled lot)" : ""));
    const rolled = lot && lkey === lot.title && (
      (st.bids != null && lot.maxBids > 0 && st.bids < lot.maxBids) ||
      (lot.ended && !st.sold && tSec != null && lot.lastSec != null && tSec > lot.lastSec + 5));
    if (lkey && lot && lkey !== lot.title && !rolled && !lot.ended && !lot.maxBids && !lot.hist.length) lot.title = lkey;
    if ((lkey && (!lot || lkey !== lot.title)) || rolled) {
      if (lot && lotLastState) endLot(lotLastState);
      lot = { title: lkey, seller: st.seller || SELLER, sub: st.sub, cond: st.cond, leaders: new Set(), hist: [], start: st.cur, viewers0: st.viewers, startedAt: Date.now(), ended: false, maxBids: 0, lastSec: null, iLed: false, lastLead: "" };
      setTimeout(() => { try { paintBar(); } catch (_) {} }, 0);   // the lot's condition tile
    }
    if (lot) {
      if (st.lead) lot.lastLead = st.lead;
      if (st.bids != null && st.bids > lot.maxBids) lot.maxBids = st.bids;
      if (tSec != null) lot.lastSec = tSec;
      if (st.meLead || isMe(st.lead)) lot.iLed = true;   // led at some point (2026-10-31: "You won!" set it too, so all phone wins had it)
      if (st.placedMax != null) lot.placedMax = st.placedMax;
      if (st.cond && st.cond !== lot.cond && !lot.ended) { lot.cond = st.cond; setTimeout(() => { try { paintBar(); } catch (_) {} }, 0); }   // a renamed lot keeps its object: follow its seller line
      lot.seenAt = Date.now();
      if (!st.sold) lot.live = true;   // seen running before its end screen (a lot first seen already sold has no proof of a bid)
    }
    // Derek's own leads ("You're winning!", no name) go in the hand history as "me", like the winner field
    const leadU = st.lead || (st.meLead && !st.ended ? "me" : "");
    if (lot && leadU) {
      lot.leaders.add(leadU);
      const h = lot.hist, last = h[h.length - 1];
      if (!last || last.u !== leadU || last.a !== st.cur) {
        h.push({ t: Math.round((Date.now() - lot.startedAt) / 1000), u: leadU, a: st.cur });
        if ((!last || last.u !== leadU) && leadU !== "me") seen(leadU, "leads");
      }
      if (h.length > 400) h.shift();
    }
    if (lot && !lot.autoRead && tSec != null && !st.sold && !st.waiting) {
      lot.autoRead = true;
      if (cfg().mode === "auto") { const k = lot.startedAt; setTimeout(() => { if (lot && lot.startedAt === k && !lot.ended) P.readNow("auto"); }, 1000); }
    }
    if (lot && st.sold && !lot.ended) endLot(st);
    st.endSent = !!(lot && lot.ended);
    st.lotStart = lot ? lot.startedAt : null;
    lotLastState = st;
    if (DOCK) paintMirror();
    const key = JSON.stringify(st);
    if (key !== lotLast) { lotLast = key; sendApp(Object.assign({ type: "cardcomp-lot" }, st)); }
  }
  // Docked (app Bridge 9; Derek, 2026-12-10: "the lower third of my screen all for CardComp ... it shapeshifts"): the small
  // card wide and low covers Whatnot's lot row, so the card goes compact (four prices in one row, a smaller picture) and a
  // line above it mirrors the lot: current bid, timer, who leads, the next bid. Read only; Derek still taps Whatnot.
  let DOCK = false;
  P.dock = function (on) { DOCK = !!on; document.body.classList.toggle("ph-dock", DOCK); paintBar(); paintMirror(); sizeSoon(); };
  function mirrorTxt(st) {
    if (!st || !lot) return "";
    if (st.waiting) return "<i>awaiting next item</i>";
    const parts = [];
    if (st.cur != null) parts.push(`<b>$${Math.round(st.cur).toLocaleString("en-US")}</b>`);
    if (st.timer && !st.ended) parts.push(esc(st.timer));
    if (st.ended) parts.push(st.sold === "me" ? '<em class="me">you won</em>' : "sold" + (st.sold && st.sold !== "?" ? " to " + esc(st.sold) : ""));
    else if (st.me) parts.push('<em class="me">you lead</em>');
    else if (st.lead) parts.push(esc(st.lead) + " leads");
    if (st.next != null && !st.ended) parts.push("next $" + Math.round(st.next).toLocaleString("en-US"));
    if (st.placedMax && !st.ended) parts.push("your max $" + st.placedMax);
    return parts.join(" · ");
  }
  function paintMirror() {
    const w = wrap(), m = w && w.querySelector("#phonemir"); if (!m) return;
    const h = DOCK ? mirrorTxt(lotLastState) : "";
    if (h && !document.body.classList.contains("ph-lots")) document.body.classList.add("ph-lots");   // its row stays between lots, so the bids under it do not jump
    if (m.innerHTML !== h) { m.innerHTML = h; sizeSoon(); }
  }
  P.mirrorTxt = mirrorTxt;   // tests
  P.screen = function (items, W, H) { try { lotTick(readLotPhone(items || [], W || 1080, H || 2340)); } catch (e) { log("lot reader: " + e.message); } };
  P.readLotPhone = readLotPhone;

  // ---------------------------------------------------------------- NEXT: ▸ on the top bar, from one good room to the next
  // (Derek, 2027-01-01; the picking is in index.html, nextRooms). The app sends Whatnot's list tiles while he scrolls it; ▸ shows
  // how many good rooms are left and opens the best one, only on his tap. App API 12; an older app never shows it.
  // Left alone while a bid of his is going in, and asks for a second tap while he leads or has a max on a running lot.
  let NEXT_SIG = "", NEXT_ARM = 0, NEXT_AT = 0, NEXT_LEFT = 0;   // NEXT_LEFT: the lot he chose to leave, never asked about twice
  const nextOn = () => napi() >= 12 && typeof nextRooms === "function";
  const lotRunning = () => !!(lot && !lot.ended && Date.now() - (lot.seenAt || 0) < 15000);
  function nextPaint() {
    if (!nextOn()) return;
    let n = 0, on = false; try { on = nextAny(); n = on ? nextRooms().length : 0; } catch (e) { log("next room: " + e.message); }
    if (!NEXT_SIG && lotRunning()) return;   // after a reload: ▸ never appears during a lot (once shown, the app keeps it: an old list is a grey 0)
    const sig = on ? String(n) : "off"; if (sig === NEXT_SIG) return;
    NEXT_SIG = sig; try { A.nextBtn(on ? n : -1); } catch (_) {}
  }
  P.list = function (tiles) { try { if (nextOn() && nextAdd(tiles)) nextPaint(); } catch (e) { log("list reader: " + e.message); } };
  P.next = function () {
    if (!nextOn()) return "";
    const now = Date.now(), say = (t) => { try { A.toast(t); } catch (_) {} };
    if (now - NEXT_AT < 1500 || now - NEXT_ARM < 800) return "";   // a double tap opens one room, and never answers the question below
    if (typeof LAST_TAP !== "undefined" && LAST_TAP && now - LAST_TAP.at < 6000) { say("your bid is going in: one moment"); return ""; }
    const st = lotLastState;
    if (lotRunning() && ((st && st.me) || lot.placedMax != null) && lot.startedAt !== NEXT_LEFT && now - NEXT_ARM > 5000) { NEXT_ARM = now; say("you have a bid on this lot: tap ▸ again to leave"); return ""; }
    NEXT_ARM = 0; if (lot) NEXT_LEFT = lot.startedAt;
    let R = []; try { R = nextRooms(now); } catch (e) { log("next room: " + e.message); }
    const x = R[0]; if (!x) { say("no rooms left: scroll Whatnot's Pokémon list for more"); nextPaint(); return ""; }
    NEXT_AT = now; nextOpened(x.id, now);
    const why = [x.start ? "$" + x.start + " starts" : "", x.singles ? "singles" : "", x.back ? "you bid there earlier" : x.known ? "you know this seller" : "new to you"].filter(Boolean).join(", ");
    say(x.s + " · " + x.viewers + " watching · " + why + " · " + (R.length - 1) + " left");
    try { A.openShow(x.id); } catch (_) {}
    nextPaint(); return x.id;
  };
  setInterval(nextPaint, 15000);
  setTimeout(nextPaint, 4000);   // a list read before the page reloaded
  P.lotNow = () => (lot ? { title: lot.title, cond: lot.cond, ended: lot.ended } : null);   // tests

  // ---------------------------------------------------------------- picture match (extension/recog/imgmatch.js, same as desktop)
  // The read frame is ranked against each candidate's TCGplayer photo; the photos come through the app (Android.img),
  // since the image CDN allows no cross-origin reads from a page. Templates are kept for the session.
  const IMGQ = {}; let IMGN = 0;
  P.img = function (req, data) { const f = IMGQ[req]; delete IMGQ[req]; if (f) f(data || ""); };
  const photo = (url) => new Promise((res) => { const r = "i" + (++IMGN); IMGQ[r] = res; try { A.img(url, r); } catch (_) { delete IMGQ[r]; res(""); } setTimeout(() => { if (IMGQ[r]) { delete IMGQ[r]; res(""); } }, 15000); });
  const TEMPS = new Map();   // photo url -> normalized cells, or null when there is no usable photo
  const INFLIGHT = new Map();   // photo url -> promise: a download already running (started at the partial reading) is shared
  function cells(url) {
    if (TEMPS.has(url)) return Promise.resolve(TEMPS.get(url));
    if (INFLIGHT.has(url)) return INFLIGHT.get(url);
    const p = (async () => {
      let t = null;
      const data = await photo(url);
      if (typeof IM === "undefined") { INFLIGHT.delete(url); return null; }   // matcher not loaded yet: do not remember "no photo"
      if (data) { try { t = IM.normalize(IM.cardCells(await IM.load(data, 300))); } catch (_) { t = null; } }
      if (TEMPS.size > 3000) TEMPS.clear();
      TEMPS.set(url, t); INFLIGHT.delete(url); return t;
    })();
    INFLIGHT.set(url, p); return p;
  }
  // Speed (Derek, 2026-10-29: "search is taking 5s each"): the picture match waited for the full reply, then downloaded
  // up to 80 photos (median 0.8 s, p90 2.7 s on the phone). The partial reading already names the card, so the photos
  // of every printing of that name start downloading then, while the model finishes.
  const picUrlOf = (c) => c && c.pid ? `https://tcgplayer-cdn.tcgplayer.com/product/${c.pid}_200w.jpg` : (typeof imgOf === "function" && c ? imgOf(c) : "");
  let WARMED = "";
  function warmPhotos(read) {
    try {
      const k = (read.name || "") + "|" + (read.language || read.lang || ""); if (!read.name || k === WARMED || typeof window.autoMatch !== "function") return;
      WARMED = k;
      const m = window.autoMatch(Object.assign({}, read, { finish: "" }), {});
      if (!m || m.kind === "foreign" || m.kind === "none") return;
      const urls = (m.pool || m.cards || []).slice(0, 80).map(picUrlOf).filter((u) => /^https:\/\/(tcgplayer-cdn\.tcgplayer\.com|images\.pokemontcg\.io)\//.test(u));
      (async () => { for (let i = 0; i < urls.length; i += 8) await Promise.all(urls.slice(i, i + 8).map(cells)); })();
    } catch (_) {}
  }
  async function picRank(msg) {
    if (typeof IM === "undefined") return { ok: false, why: "no picture matcher", cands: 0 };
    const f = FRAMES.get(String(msg.key));
    if (!f) return { ok: false, why: "frame gone", cands: 0 };
    const t0 = Date.now();
    if (!f.px) f.px = await (f.pxP || IM.load(f.img));
    const cands = (msg.cands || []).slice(0, 80).filter((c) => c && c.id && /^https:\/\/(tcgplayer-cdn\.tcgplayer\.com|images\.pokemontcg\.io)\//.test(c.u || ""));
    const je = JOURNAL && String(msg.key) === JOURNAL.fkey ? JOURNAL : null;
    if (pmOn() && f.box && cands.length) {
      let fp = null;
      try {
        const fresh = cands.filter((c) => !PM.known(PM.pidOf(c)));   // newer than the fingerprint file: one model run each on its photo, kept
        if (fresh.length <= PM_NEW) {
          await Promise.all(fresh.map(async (c) => { const d = await photo(c.u); await PM.learn(PM.pidOf(c), d ? await createImageBitmap(await (await fetch(d)).blob()) : null); }));
          if (!f.bmp) f.bmp = await createImageBitmap(await (await fetch(f.img)).blob());
          fp = await PM.rank(f.bmp, f.box, cands);
        }
      } catch (e) { log("picture fingerprints: " + e.message); }
      if (fp) {
        const ms = Date.now() - t0;
        log({ by: "fp", pic: fp.v.top, s: fp.v.s, sure: fp.v.sure, pics: fp.pics, ms });
        if (je) je.pic = { by: "fp", top: fp.v.top, s: fp.v.s, sure: fp.v.sure, pics: fp.pics, ms, ranked: fp.ranked.slice(0, 5).map((x) => [x.id, +(+x.s || 0).toFixed(3)]) };
        // the older pixel match still runs behind it, for the journal only: where the two disagree is what the next tuning reads
        if (je && typeof IM !== "undefined") picOld(f, cands).then((o) => { if (o && je.pic && je.pic.by === "fp") je.pic.old = o; }, () => {});
        return { ok: true, ranked: fp.ranked.slice(0, 40), v: fp.v, box: true, cands: cands.length, pics: fp.pics, ms, dl: 0, by: "fp" };
      }
    }
    if (f.zoomLater) { const z = f.zoomLater; f.zoomLater = null; z(); }
    const got = [];
    for (let i = 0; i < cands.length; i += 8) got.push(...await Promise.all(cands.slice(i, i + 8).map(async (c) => ({ id: c.id, t: await cells(c.u) }))));
    const temps = got.filter((x) => x.t), dl = Date.now() - t0;
    for (const x of temps) x.same = temps.filter((y) => y === x || IM.sim(x.t, y.t) > 0.995).length;   // one photo under 3+ ids = "image coming soon"
    const usable = temps.filter((x) => x.same < 3);
    if (!usable.length) return { ok: false, why: "no pictures", cands: cands.length };
    const ranked = IM.match(f.px, f.box, usable), v = IM.verdict(ranked, usable);
    log({ pic: v.top, s: v.s, sure: v.sure, pics: usable.length, ms: Date.now() - t0 });
    if (je) je.pic = { top: v.top, s: v.s, sure: v.sure, pics: usable.length, ms: Date.now() - t0, ranked: ranked.slice(0, 5).map((x) => [x.id, +(+x.s || 0).toFixed(3)]) };
    return { ok: true, ranked: ranked.slice(0, 40), v, box: !!f.box, cands: cands.length, pics: usable.length, ms: Date.now() - t0, dl };
  }
  async function picOld(f, cands) {
    if (!f.px) f.px = await (f.pxP || IM.load(f.img));
    const got = [];
    for (let i = 0; i < cands.length; i += 8) got.push(...await Promise.all(cands.slice(i, i + 8).map(async (c) => ({ id: c.id, t: await cells(c.u) }))));
    const temps = got.filter((x) => x.t);
    for (const x of temps) x.same = temps.filter((y) => y === x || IM.sim(x.t, y.t) > 0.995).length;
    const usable = temps.filter((x) => x.same < 3); if (!usable.length) return null;
    const v = IM.verdict(IM.match(f.px, f.box, usable), usable);
    return { top: v.top, s: v.s, sure: v.sure };
  }

  // ---------------------------------------------------------------- the page's own clipboard and shortcuts, phone versions
  // Copy: the WebView's navigator.clipboard is refused in an unfocused overlay and the page then falls back to focusing a
  // hidden textarea, which would flash the keyboard on every bid. The app copies instead.
  try {
    const cb = navigator.clipboard || {};
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: Object.assign(Object.create(Object.getPrototypeOf(cb) || null), { writeText: (t) => { try { A.copy(String(t)); return Promise.resolve(); } catch (e) { return Promise.reject(e); } }, readText: () => Promise.reject(new Error("no")) }) });
  } catch (_) {}
  // A long press fires "contextmenu", which the desktop maps to "read now" (right-click): on a phone that read cards by accident
  window.addEventListener("contextmenu", (e) => { e.stopImmediatePropagation(); }, true);
  // Taps on the card line count as touching the results (auto-ui then never reorders them under the finger)
  const touched = () => { const r = $("#results"); if (r) r.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); };

  // ---------------------------------------------------------------- messages from the app (what the extension's background answers)
  const FAST_OK = {};   // product id -> {ok, at}: the last fast read of it
  const HANDLED = new Set(["cardcomp-status", "cardcomp-auto-hello", "cardcomp-auto-config", "cardcomp-auto-read", "cardcomp-bid", "cardcomp-open-bg",
    "cardcomp-auto-img", "cardcomp-auto-match", "cardcomp-auto-outcome", "cardcomp-log-save", "cardcomp-live-save", "cardcomp-log-read", "cardcomp-log-edit",
    "cardcomp-log-prune", "cardcomp-tcg-fast", "cardcomp-snapshot", "cardcomp-live-test", "cardcomp-tcg-post", "cardcomp-inv-get", "cardcomp-budget-get", "cardcomp-bidset-get", "cardcomp-bidset-save"]);
  window.addEventListener("message", (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data; if (!d || typeof d.type !== "string" || !HANDLED.has(d.type)) return;
    try { handle(d); } catch (err) { log("handle " + d.type + ": " + err.message); }
  });
  // Derek's listed copies for the open card: the desktop extension's price check writes every listed SKU to pricecheck.json in
  // the private cardcomp-data repo (every 3 h while Chrome runs); the phone reads that file with the app's GitHub key.
  // Same reply as the extension's (pricing-bg.js invHandle): rows [name, set, number, condition, qty, price, product line].
  // sold: near mint cards he has sold before (sold/sold.json there), the same shape as extension/sold.js; null = not read.
  let INV = null, SOLD = null;
  async function soldGet(tok) {
    if (SOLD && Date.now() - SOLD.got < 6 * 3600e3) return SOLD.v;
    try {
      const r = await fetch("https://api.github.com/repos/pm-derek/cardcomp-data/contents/sold/sold.json", { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github.raw+json" }, cache: "no-store" });
      const j = r.ok ? await r.json() : null; if (!j || j.v !== 1 || !Array.isArray(j.rows)) return null;
      SOLD = { got: Date.now(), v: { since: String(j.since || ""), rows: j.rows } }; return SOLD.v;
    } catch (_) { return null; }
  }
  const INV_LINES = ["Pokemon", "Pokemon Japan", "One Piece Card Game", "Lorcana TCG"];
  async function invGet() {
    if (INV && Date.now() - INV.got < 10 * 60e3) return INV.r;
    let tok = ""; try { tok = A.key("github") || ""; } catch (_) {}
    if (!tok) return { ok: false, why: "no GitHub key in the app" };
    try {
      const r = await fetch("https://api.github.com/repos/pm-derek/cardcomp-data/contents/pricecheck.json?t=" + Date.now(),
        { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github.raw+json" }, cache: "no-store" });
      if (!r.ok) throw new Error("GitHub " + r.status);
      const j = await r.json(), ix = {}; (j.cols || []).forEach((c, i) => { ix[c] = i; });
      if (!("name" in ix && "qty" in ix && "price" in ix)) throw new Error("unknown price check format");
      const rows = (j.rows || []).filter((x) => INV_LINES.includes(String(x[ix.line] || "").trim()) && x[ix.num])
        .map((x) => [x[ix.name], x[ix.set], x[ix.num], x[ix.cond], x[ix.qty], x[ix.price], x[ix.line]]);
      INV = { got: Date.now(), r: { ok: true, at: Date.parse(j.checkedAt) || 0, rows, sold: await soldGet(tok) } };
      return INV.r;
    } catch (e) { log("listed copies: " + e.message); return { ok: false, why: e.message }; }
  }
  // Monthly goals: budget.json, which the Sales Tracker writes to cardcomp-data from its Cash forecast (no balances).
  let BUDGET = null;
  async function budgetGet() {
    if (BUDGET && Date.now() - BUDGET.got < 10 * 60e3) return BUDGET.r;
    let tok = ""; try { tok = A.key("github") || ""; } catch (_) {}
    if (!tok) return { ok: false, why: "no GitHub key in the app" };
    try {
      const r = await fetch("https://api.github.com/repos/pm-derek/cardcomp-data/contents/budget.json?t=" + Date.now(),
        { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github.raw+json" }, cache: "no-store" });
      if (r.status === 404) return { ok: false, why: "none" };
      if (!r.ok) throw new Error("GitHub " + r.status);
      const j = await r.json();
      if (!j || j.v !== 1 || !/^\d{4}-\d{2}$/.test(j.month)) throw new Error("unknown budget format");
      const n = (v) => (Number.isFinite(+v) ? Math.round(+v) : 0), dd = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
      BUDGET = { got: Date.now(), r: { ok: true, b: { v: 1, month: j.month, asOf: dd(j.asOf), close: dd(j.close), safe: n(j.safe),
        planToClose: n(j.planToClose), planMonth: n(j.planMonth), goal: n(j.goal), buffer: n(j.buffer) } } };
      return BUDGET.r;
    } catch (e) { log("budget: " + e.message); return { ok: false, why: e.message }; }
  }
  // The bid settings the desktop saves (bid-settings.json in cardcomp-data): the app checks every field and bids from them,
  // so the phone and the desktop give the same bid. Read only here: the phone has no settings screen.
  async function bidsetGet() {
    let tok = ""; try { tok = A.key("github") || ""; } catch (_) {}
    if (!tok) return { ok: false, why: "no GitHub key in the app" };
    try {
      const r = await fetch("https://api.github.com/repos/pm-derek/cardcomp-data/contents/bid-settings.json?t=" + Date.now(),
        { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github.raw+json" }, cache: "no-store" });
      if (r.status === 404) {   // also what GitHub answers a key that cannot see the repo
        const p = await fetch("https://api.github.com/repos/pm-derek/cardcomp-data", { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" }, cache: "no-store" });
        if (!p.ok) throw new Error("the GitHub key cannot read cardcomp-data");
        return { ok: false, none: true, why: "none" };
      }
      if (!r.ok) throw new Error("GitHub " + r.status);
      return { ok: true, set: await r.json() };
    } catch (e) { log("bid settings: " + e.message); return { ok: false, why: e.message }; }
  }
  function handle(d) {
    switch (d.type) {
      case "cardcomp-status": status(); break;
      case "cardcomp-auto-hello": state(); break;
      case "cardcomp-auto-config": A.setCfg(JSON.stringify({ mode: d.mode, model: d.model })); state(); break;
      case "cardcomp-auto-read": P.readNow("app"); break;
      case "cardcomp-bid": {   // copied always; with the screen reader on, the app also opens Whatnot's Custom sheet and enters it
        if (preOK()) { prebidSend(d.amount); if (MODE === "list") setTimeout(() => { if (MODE === "list") setMode("card"); }, 900); break; }
        let r = {}; try { r = JSON.parse(A.bid(String(d.amount), String(d.name || "")) || "{}"); } catch (e) { r = { ok: false, why: e.message }; }
        if (r.pending) { FLASH = { txt: "…", cond: (typeof LAST_TAP !== "undefined" && LAST_TAP && LAST_TAP.cond) || "NM", until: Date.now() + 4000 }; paintBar(); }
        else P.bidAck(r);
        if (MODE === "list") setTimeout(() => { if (MODE === "list") setMode("card"); }, 900);
        break;
      }
      case "cardcomp-open-bg": {   // a condition link: the fast read answers in ~1 s; the browser opens only when it cannot
        const url = String(d.url || ""), pid = (/\/product\/(\d+)/.exec(url) || [])[1] || "", t0 = Date.now();
        const wait = () => { const f = FAST_OK[pid]; if (f && f.at >= t0 - 500) { if (!f.ok) A.open(url); return; } if (Date.now() - t0 > 4000) { A.open(url); return; } setTimeout(wait, 150); };
        if (pid) wait(); else A.open(url);
        break;
      }
      case "cardcomp-auto-img": if (SCAN.post) checkOn("pic", 12000); picRank(d).finally(() => checkOff("pic")).then((r) => toApp(Object.assign({ type: "cardcomp-auto-img-ack" }, r, { key: d.key, n: d.n || 1 })),
        (e) => toApp({ type: "cardcomp-auto-img-ack", key: d.key, n: d.n || 1, cands: 0, ok: false, why: e.message })); break;
      case "cardcomp-tcg-post": {   // Chinese copy prices: listings / latest sales of one product, through the app (no proxy needed)
        const url = String(d.url || "");
        if (!/^https:\/\/(mp-search-api\.tcgplayer\.com\/v1\/product\/\d+\/listings|mpapi\.tcgplayer\.com\/v2\/product\/\d+\/latestsales)$/.test(url)) { toApp({ type: "cardcomp-tcg-post-ack", req: d.req, ok: false, err: "not a TCGplayer listings address" }); break; }
        nativeFetch(url, { method: "POST", body: JSON.stringify(d.body || {}) })
          .then(async (r) => { if (!r.ok) throw new Error(new URL(url).host + " " + r.status); return r.json(); })
          .then((j) => toApp({ type: "cardcomp-tcg-post-ack", req: d.req, ok: true, j }), (e) => toApp({ type: "cardcomp-tcg-post-ack", req: d.req, ok: false, err: e.message }));
        break;
      }
      case "cardcomp-budget-get": budgetGet().then((r) => toApp(Object.assign({ type: "cardcomp-budget-get-ack", req: d.req }, r))); break;   // GOALS
      case "cardcomp-bidset-get": bidsetGet().then((r) => toApp(Object.assign({}, r, { type: "cardcomp-bidset-get-ack", req: d.req, ro: true }))); break;   // BIDSET
      case "cardcomp-bidset-save": toApp({ type: "cardcomp-bidset-save-ack", req: d.req, ok: false, why: "settings are changed on the desktop" }); break;
      case "cardcomp-inv-get": invGet().then((r) => toApp(Object.assign({ type: "cardcomp-inv-get-ack", req: d.req }, r))); break;   // listed copies
      case "cardcomp-tcg-fast":   // every condition from TCGplayer's data services (extension/tcgfast.js through the app)
        fastReady.then(async (f) => {
          let r;
          if (!f) r = { ok: false, errs: ["fast read not loaded"] };
          else { try { r = await f(d); r.ok = Object.values(r.conds || {}).some((c) => c.market > 0); } catch (e) { r = { ok: false, errs: [e.message] }; } }
          FAST_OK[String(d.pid)] = { ok: !!r.ok, at: Date.now() };
          if (d.auto) checkOff("tcg");
          if (r.ok || !d.auto) toApp(Object.assign({}, r, { type: "cardcomp-tcg-fast-ack", req: d.req }));
          paintBar();
        });
        break;
      case "cardcomp-log-save": storeReady.then((S) => { if (S) S.queueLog(d.rec); }); break;
      case "cardcomp-live-save": storeReady.then((S) => { if (S) S.queue(d.key, d.rec); }); break;
      case "cardcomp-log-read": case "cardcomp-log-edit": case "cardcomp-log-prune":
        storeReady.then(async (S) => {
          let r;
          if (!S) r = { ok: false, why: "log store not loaded" };
          else try { r = d.type === "cardcomp-log-read" ? await S.readLog(d.since) : d.type === "cardcomp-log-edit" ? await S.editLog(d.key, d.card, !!d.clear, d.patch, d.rowPatch) : await S.pruneLog(d.since, d.before); }
          catch (e) { r = { ok: false, why: e.message }; }
          toApp(Object.assign({ type: d.type + "-ack" }, r));
        });
        break;
      case "cardcomp-snapshot": toApp({ type: "cardcomp-snapshot-ack", ok: false, why: "not on the phone yet" }); break;
      case "cardcomp-live-test": toApp({ type: "cardcomp-live-test-ack", ok: false, why: "not on the phone yet" }); break;
      default: log({ unhandled: d.type });   // log / live store: phase 1
    }
  }

  // ---------------------------------------------------------------- modes
  // card   = the compact floating card: name, bid, NM / LP / MP, what was read (default, and after every read)
  // list   = search box, results and the open card's condition grid (tap the name, ▾ or the status line)
  // typing = list while the search box has focus (the panel moves to the top so the keyboard does not cover it)
  // The panel is as tall as what it shows (Android.size): no dead space, and it is dragged wherever the stream allows.
  let MODE = "card", MODE_BEFORE_TYPING = "card";
  // find = the search box inside the small card (Derek, 2026-12-09: "I click the magnifying glass, it expands, it feels very
  // disruptive; sometimes I just want to search"): MODE stays "card", the panel keeps its width and place (native moves it
  // only as far as the keyboard needs), the card shows the top match as you type, ≡ the others, ⤢ opens the full view.
  // Needs the app's Bridge 8 (Android.api); older apps keep 🔍 = the full view.
  const napi = () => { try { return typeof A.api === "function" ? +A.api() || 7 : 7; } catch (_) { return 7; } };
  let FIND = false;
  const qFocused = () => { const q = $("#q"); return !!q && document.activeElement === q; };
  function startFind() {
    window.ZH_LAST = null; SHOW_PICK = false;
    TOUCH_FIELD_AT = Date.now(); try { A.focus(true); } catch (_) {}
    if (napi() < 8) { setMode("list"); const q0 = $("#q"); if (q0) { q0.focus(); q0.select(); } return; }
    if (MODE !== "card") setMode("card");
    FIND = true; document.body.classList.add("ph-find");
    try { A.layout("find"); } catch (_) {}
    const q = $("#q"); if (q) { q.focus(); q.select(); }
    paintBar(); lastH = 0; sizeSoon();
  }
  function endFind(toList) {
    if (!FIND) return;
    FIND = false; document.body.classList.remove("ph-find");
    if (toList) { setMode("list"); return; }
    try { A.layout("card"); } catch (_) {}
    paintBar(); lastH = 0; sizeSoon();
  }
  P.find = () => FIND;
  // the 🔍 on the app's top bar (Derek, 2026-12-18: "I have to get the screen large enough to find the magnifying glass"):
  // the same search in the small card, at any panel size; a second tap closes it. App API 11.
  P.search = () => { if (FIND) endFind(); else startFind(); };
  function setMode(m, show) {
    if (P.peekHide) P.peekHide();   // the large picture never outlives the view it was opened from
    if (m !== "card" && m !== "list" && m !== "typing") return;
    const changed = m !== MODE; MODE = m; setTimeout(pmPaint, 0);
    document.body.classList.remove("ph-card", "ph-list", "ph-typing"); document.body.classList.add("ph-" + m);
    if (changed || show) { try { A.layout(m === "card" && show ? "card-show" : m); } catch (_) {} }   // "card" alone never unfolds a folded panel
    if (m === "card") window.scrollTo(0, 0);
    if (m === "list") setTimeout(() => { const o = $("#results .card.open"); if (o) o.scrollIntoView({ block: "start" }); }, 60);
    try { paintBar(); } catch (e) { log("paintBar: " + e.message); }
    lastH = 0; sizeSoon();   // always report the height after a mode change (the panel's size follows it)
  }
  P.setMode = setMode; P.mode = () => MODE;
  // A touch on Whatnot outside the panel: the full view goes back to the small card (Derek: "couldn't shrink it").
  let OUT_TO_CARD = false;   // typing when the outside touch came: the box blurs first, then this sends it to the small card
  P.outside = function () { if (FIND) P.blur(); else if (MODE === "list") setMode("card"); else if (MODE === "typing") OUT_TO_CARD = true; };
  // A result tapped in the full view: back to the small card, showing that card (its row click opens it first).
  document.addEventListener("click", (e) => {
    if (MODE !== "list") return;
    const row = e.target && e.target.closest && e.target.closest("#results .card .row");
    if (!row || e.target.closest(".bids,.cpy,a,.pchip,button,input")) return;
    const card = row.closest(".card");
    setTimeout(() => { const i = cands().indexOf(card); if (i >= 0) { CUR = i; OPENED = null; } setMode("card"); }, 0);
  });
  P.back = function () {   // Android Back inside the panel
    if (FIND) { P.blur(); endFind(); }
    else if (MODE === "typing") P.blur();
    else if (MODE === "list") setMode("card");
    else { try { A.collapse(); } catch (_) {} }
  };

  // keyboard: the window is focusable only while a text field has focus (native drops it on any touch outside)
  const isField = (t) => !!(t && t.closest && t.closest("input:not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable]")) &&
    getComputedStyle(t).opacity !== "0";   // the page's copy fallback focuses an invisible textarea: no keyboard for that
  // The panel window is never focusable on its own (it would take the keyboard and Back from Whatnot): touching a text
  // field asks for focus first. Chromium may hold focus events until the window has focus, so this goes on pointerdown.
  let TOUCH_FIELD_AT = 0;   // a focus without a touch on a field just before it is the page's own (a new lot selects the box on desktop): undone on the phone
  document.addEventListener("pointerdown", (e) => { if (isField(e.target)) { TOUCH_FIELD_AT = Date.now(); try { A.focus(true); } catch (_) {} if (e.target.id === "q" && document.activeElement === e.target && MODE !== "typing" && !FIND) { MODE_BEFORE_TYPING = MODE; setMode("typing"); } } }, true);
  P.wantFocus = () => { TOUCH_FIELD_AT = Date.now(); };
  document.addEventListener("focusin", (e) => {
    if (!isField(e.target)) return;
    if (MODE !== "typing" && !FIND && Date.now() - TOUCH_FIELD_AT > 1500) { const t = e.target; setTimeout(() => { if (document.activeElement === t) t.blur(); }, 0); return; }
    try { A.focus(true); } catch (_) {}
    if (e.target.id === "q" && MODE !== "typing" && !FIND) { MODE_BEFORE_TYPING = MODE; setMode("typing"); }
  }, true);
  document.addEventListener("focusout", (e) => {
    if (!isField(e.target)) return;
    setTimeout(() => {
      if (isField(document.activeElement)) return;
      try { A.focus(false); } catch (_) {}
      if (FIND) endFind();   // Enter, Go, a tap on the card or outside: the small card with the top match, no keyboard
      if (MODE === "typing") setMode(OUT_TO_CARD ? "card" : ($("#q") && $("#q").value.trim()) ? "list" : MODE_BEFORE_TYPING === "typing" ? "card" : MODE_BEFORE_TYPING);
      OUT_TO_CARD = false;
    }, 150);
  }, true);
  P.blur = function () { try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (_) {} };

  // height: what the page shows, reported to the native panel (it caps it at 62% of the screen; the list scrolls inside)
  let sizeT = 0, lastH = 0;
  function sizeSoon() { clearTimeout(sizeT); sizeT = setTimeout(sizeNow, 60); }
  window.addEventListener("resize", () => sizeSoon());   // a wider or narrower panel resizes the picture (sizeArt)
  function sizeNow() {
    const h = fitLevel();
    if (Math.abs(h - lastH) < 2) return sizeMore();
    lastH = h; try { A.size(h); } catch (_) {}
    sizeMore();
  }
  // CSS zoom on <html>: offsetHeight is in unzoomed CSS px, the window needs zoomed ones. The match list under the card
  // (#phonemore) is left out: it only fills the room Derek gave the panel, it never asks for more.
  // Shrink by rank (Derek, 2026-12-16: "as I drag to make it really small, the images and text don't resize with me ... a
  // stacked rank list of what matters most, so as we shrink the overlay we don't lose things that matter"). A panel dragged
  // shorter than the card drops the least important parts first, one step at a time (#phonecard.s1 .. s6, cumulative):
  // s1 scan status line, goal line, lot mirror (printing chips flatten, never go); s2 set / number / state line and the buttons (name stays, one line);
  // s3 market and b/e under each bid (tiles 36 px, picture 54 x 75); s4 the picture (four bids in one row, printing as
  // text before the name); s5 the red warnings; s6 the other conditions: one line, name + the lot's bid (else NM), the printing chips under it.
  // The native panel is told the FULL card's height, never the shrunk one: it compares a let-go with what the page shows
  // (within 28 dp = back to fitting the card), so a shrunk height would read as "fits" and spring back. Small card only.
  let LVL = 0;
  const LVL_MAX = 6;
  function setLvl(l) { const w = wrapEl; if (!w) return; for (let k = 1; k <= LVL_MAX; k++) w.classList.toggle("s" + k, k <= l); LVL = l; }
  // what lands late, when the panel is short: x1 the scan status line, x2 the last-sold line of a thin card, x3 the set line (its
  // room goes to "market over its sales"), x4 that line too (a ⚠ stays before the name), x5 the row under the picture
  // is the name alone, x6 an alert shares the name's row (right side), so the name and its ⚠ stay, x7 at the smallest panel the one bid is 28 px so the printing chips are whole
  const X_MAX = 7;
  function setX(x) { const w = wrapEl; if (!w) return; for (let k = 1; k <= X_MAX; k++) w.classList.toggle("x" + k, k <= x); }
  function fitLevel() {
    const w = wrapEl, l0 = LVL;
    if (!w || !w.isConnected) return natural();
    w.classList.toggle("nw", w.clientWidth > 0 && w.clientWidth < 236);   // narrow: smaller picture and bid text, nothing cut
    sizeArt(w);
    if (LVL) setLvl(0);
    setX(0);
    const h0 = natural(), top = w.querySelector("#phonebar>.pc") ? LVL_MAX : 1;   // the pickers and "no card yet" only lose the extras
    if (MODE === "card" && !FIND && ROOM > 0 && h0 > ROOM + 2) {
      // The size comes from the card alone, never from what lands late under it (Derek, 2026-12-22: "something else loads ... it
      // causes the buttons to shift"; at a dragged size the last-sold line or an alert used to shrink or move the bids under his
      // finger). Those lines then take only the room that is left, giving way in steps (.x1 .. .x7) without touching the bids.
      let l = 0;
      w.classList.add("core");
      while (natural() > ROOM + 2 && l < top) setLvl(++l);
      w.classList.remove("core");
      for (let x = 0; x < X_MAX && natural() > ROOM + 2;) setX(++x);
      { const pi = w.querySelector("#phonebar>.pi"); if (pi) w.style.setProperty("--py", Math.round(pi.offsetTop + pi.offsetHeight / 2 - 11) + "px"); }
    }
    if (LVL !== l0) w.scrollTop = 0;
    fitBids(w);
    try { goalFit(); } catch (_) {}
    return h0;
  }
  // a bid wider than its tile (narrow panel, a big number, a wide font) steps its text down until it fits, never under 9 px
  // (a <style> of its own, not the tile's style attribute: paintBar compares #phonebar's HTML to skip repaints)
  let fitCss = null;
  function fitBids(w) {   // and a printing name wider than its chip or badge ("Shadowless" at 205 px): smaller text, never "Shado…"
    if (!fitCss) { fitCss = document.createElement("style"); document.head.appendChild(fitCss); }
    if (fitCss.textContent) fitCss.textContent = "";
    const out = [];
    w.classList.remove("nof", "emt");   // "DMG +38%" wider than a one-row tile: smaller text on all of them
    if ([...w.querySelectorAll("#phonebar .pb em")].some((x) => x.clientWidth > 0 && textW(x) > x.parentNode.clientWidth - 4)) w.classList.add("emt");
     // "72% of $74.53" wider than a tile: "72% $74.53" on every tile, never "$7…"
    if ([...w.querySelectorAll("#phonebar .pb small")].some((x) => x.clientWidth > 0 && textW(x) > x.parentNode.clientWidth - 5)) w.classList.add("nof");
    { let f = 99; for (const x of w.querySelectorAll("#phonebar .pb small")) { const box = x.parentNode.clientWidth - 5, need = textW(x); if (box > 0 && need > box) f = Math.min(f, Math.max(x.classList.contains("pby") ? 6.5 : 7.5, Math.floor((parseFloat(getComputedStyle(x).fontSize) || 10) * box / need * 4) / 4)); }
      if (f < 99) out.push(`#phonebar .pb small{font-size:${f}px!important}`); }
    for (const b of w.querySelectorAll("#phonebar .pb b")) {
      const box = b.parentNode.clientWidth - 2, c = b.parentNode.dataset.c; if (box <= 0 || !c || b.scrollWidth <= box) continue;
      const f0 = parseFloat(getComputedStyle(b).fontSize) || 16, f = Math.max(9, Math.floor(f0 * box / b.scrollWidth));
      out.push(`#phonebar .pb[data-c="${c}"] b{font-size:${f}px!important}`);
    }
    const fit = (els, sel) => { let f = 99; for (const b of els) { const cs = getComputedStyle(b), box = b.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight), need = textW(b); if (box > 0 && need > box - 0.5) f = Math.min(f, Math.max(6.5, Math.floor((parseFloat(getComputedStyle(b).fontSize) || 10) * (box - 1) / need * 4) / 4)); } if (f < 99) out.push(`${sel}{font-size:${f}px!important;letter-spacing:-.2px!important}`); };
    fit(w.querySelectorAll("#phonebar .pq b"), "#phonebar .pp .pq b");
    fit(w.querySelectorAll("#phonebar .pimg .pbadge:not(.miss)"), "#phonebar .pimg .pbadge:not(.miss)");
    if (out.length) fitCss.textContent = out.join("");
  }
  const textW = (e) => { const g = document.createRange(); g.selectNodeContents(e); return g.getBoundingClientRect().width / (ZOOM || 1); };
  // a wider panel gets a bigger picture (27% of the width, 82 to 130 px) and taller price tiles beside it to match
  function sizeArt(w) {
    const cw = w.clientWidth, pw = cw > 0 ? Math.max(82, Math.min(130, Math.round(cw * 0.27))) : 82;
    const ph = Math.round(pw * 115 / 82), pr = Math.max(56, Math.floor((ph - 3) / 2));
    if (w.style.getPropertyValue("--pw") === pw + "px") return;
    w.style.setProperty("--pw", pw + "px"); w.style.setProperty("--ph", ph + "px"); w.style.setProperty("--pr", pr + "px");
  }
  P.level = () => LVL;   // tests
  function natural() {
    const w = $(".wrap"), el = w || document.body, z = ZOOM || 1, m = $("#phonemore");
    return Math.ceil((el.offsetHeight - (m && m.offsetParent ? m.offsetHeight : 0)) * z);
  }
  // the panel's room (Android, CSS px under the grip): taller than the card when Derek dragged ⤢ up (split screen, half the
  // screen): the other matches fill it, scrolling
  let ROOM = 0;
  P.room = (px) => { const r = +px || 0; if (r === ROOM) return sizeMore(); ROOM = r; paintBar(); sizeNow(); };
  function sizeMore() {
    const m = $("#phonemore"); if (!m) return;
    const z = ZOOM || 1, extra = MODE === "card" && ROOM && !LVL ? ROOM - natural() - 6 : 0, hc = Math.floor(extra / z);
    const show = hc >= 48 && !!m.firstChild;
    m.style.display = show ? "" : "none";
    if (show && m.style.height !== hc + "px") m.style.height = hc + "px";
  }
  P.sizeNow = () => { lastH = 0; sizeNow(); };

  const css = document.createElement("style");
  css.textContent =
    "html,body{min-height:0!important;height:auto!important}body.phone{padding:0}body.phone .wrap{padding:2px 8px 4px}body.ph-list .wrap,body.ph-typing .wrap{padding-bottom:12px}" +
    "body.phone h1,body.phone #gear,body.phone #settings,body.phone #filterbar,body.phone #filterwrap,body.phone #stale,body.phone #wnstat,body.phone #cart,body.phone #readbig{display:none!important}" +
    "body.phone .searchrow{position:static!important;padding:4px 0;gap:4px}body.phone #q{padding:9px 10px;font-size:15px}body.phone #langbtn{padding:6px 8px;min-width:40px}" +
    "body.phone #lotstrip{padding:3px 7px;font-size:11.5px}" +
    "body.phone #automodes,body.phone #automodel,body.phone #gamesel,body.phone select{display:none!important}" +
    "body.phone #autoline{padding:2px 6px;font-size:11px;display:-webkit-box!important;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}body.phone #autoline.full{-webkit-line-clamp:unset}" +
    // card: only the card line and the status line (plus the lot strip when phase 1 feeds it)
    "body.ph-card .searchrow{padding-bottom:0!important}body.ph-card{overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain}body.ph-card .searchrow>*:not(#phonecard){display:none!important}" +
    "#phonealert{font-size:10.5px;line-height:1.3;color:var(--red);display:flex;flex-wrap:wrap;align-items:center;gap:2px 8px;padding:1px 0}#phonealert:empty{display:none}" +
    "#phonealert .pzh{flex:1 1 100%;display:flex;align-items:center;gap:6px;color:var(--ink);font-size:11px;border:1px solid var(--red);border-radius:7px;padding:4px 6px;margin:2px 0}" +
    "#phonealert .pzh span{flex:1;min-width:0}#phonealert .pzh button{flex:none;font-size:14px;color:#000;background:var(--gold);border-color:var(--gold);padding:6px 10px}" +
    "#phonebar .zl{font-size:11px;line-height:1.3;color:var(--ink);margin-top:3px}#phonebar .zl small{color:var(--dim);font-size:10px}#phonebar .zl.on b{color:var(--gold)}" +
    "#phonebar .zhb{font:inherit;font-size:16px;font-weight:800;color:#000;background:var(--gold);border:0;border-radius:8px;padding:7px 14px}#phonebar .zl .bad{color:var(--red)}" +
    "#phonealert .palt{flex:1 1 100%;min-width:0;box-sizing:border-box;display:flex;align-items:center;gap:6px;color:var(--ink);font-size:11px;border:1px dashed var(--line);border-radius:7px;padding:3px 6px;margin:2px 0}" +
    "#phonealert .palt span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#phonealert .palt.ok{color:#33a876;border-color:#33a876}" +
    "#phonealert .palt.sure{border:1px solid var(--gold)}#phonealert .palt button{flex:none;font-size:13px;color:#000;background:var(--gold);border-color:var(--gold);padding:5px 9px}" +
    "#phonealert .pwarn{flex:1 1 100%;background:#c0392b;color:#fff;font-weight:800;font-size:13px;line-height:1.3;border-radius:8px;padding:8px 10px;margin:3px 0;animation:phsh .3s 3}" +
    "#phonestat .okn{color:var(--gold)}" +
    "#phonealert .na{color:var(--gold)}#phonealert button{font:inherit;font-size:11px;font-weight:700;color:var(--ink);background:rgba(255,107,107,.14);border:1px solid var(--red);border-radius:6px;padding:3px 8px}" +
    "body:not(.ph-card) #phonealert{display:none}" +
    "body.ph-card .searchrow~*,body.ph-card #autoline{display:none!important}" +
    "body.ph-typing #phonestat{display:none}body.ph-typing #read,body.ph-typing #status,body.ph-typing #autoline{display:none!important}" +
    // find: the search box and its chips come back inside the small card (box last, nearest the keyboard)
    "body.ph-card.ph-find .searchrow>#qrow{display:flex!important;order:3}body.ph-card.ph-find .searchrow>#sug{display:flex!important;order:2}body.ph-card.ph-find .searchrow>#sug:not(.on){display:none!important}" +
    "body.ph-find #phonestat{display:none}body.ph-find #q{padding:8px 10px;font-size:15px}" +
    "#phonemore{overflow-y:auto;overscroll-behavior:contain;border-top:1px solid var(--line);padding-top:6px}body:not(.ph-card) #phonemore{display:none!important}" +
    "#phonemore .pm{display:flex;align-items:center;gap:7px;padding:4px 2px;border-bottom:1px solid var(--line);cursor:pointer}#phonemore .pm.on{background:rgba(232,185,35,.10)}" +
    "#phonemore .pmim{flex:none;width:30px;height:42px;border-radius:3px;overflow:hidden;background:var(--panel2)}#phonemore .pmim img{width:100%;height:100%;object-fit:cover;display:block}" +
    "#phonemore .pmt{flex:1;min-width:0;line-height:1.25}#phonemore .pmt b{display:block;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#phonemore .pmt span{display:block;font-size:11px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    "#phonemore .pmp{flex:none;text-align:right;font-size:12px;line-height:1.25}#phonemore .pmp small{display:block;font-size:10px;color:var(--dim)}#phonemore .pmh{font-size:10.5px;color:var(--dim);padding:2px 2px 1px}" +
    "#phonecard{font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:var(--ink)}" +
    // B2 (Derek, 2026-11-30: "option 2, the image stays large, the module smaller, all prices by scrolling"): picture left, name /
    // set / state beside it with a row of 36 px buttons, the condition tiles in one sideways row under both
    // B2, tightened (Derek, 2026-11-30, first live look: "the dialog is now taller; move Growlithe, Sandstorm, 1/16
    // somewhere else; highlight whether the printing is normal, holo or reverse"): the picture with NM / LP / MP / HP beside
    // it in two rows (swipe for DMG), name / set / state on one line with the buttons under them, the printing as a badge
    // on the picture
    "#phonebar .pc{display:flex;gap:7px;align-items:flex-start;padding:3px 0 0}" +
    "#phonebar .pimg{flex:none;width:var(--pw,82px);height:var(--ph,115px);border-radius:6px;overflow:hidden;background:var(--panel2);position:relative}" +
    "#phonebar .pbadges{position:absolute;left:0;right:0;bottom:0;display:flex;flex-direction:column}#phonebar .pbadges.off{outline:2px solid var(--red);outline-offset:-2px}#phonebar .pbadge.miss{background:var(--red);font-size:9px;letter-spacing:0}" +
    "#phonebar .pwr{position:absolute;left:1px;top:42%;transform:translateY(-50%);z-index:2;width:18px;height:18px;border-radius:9px;font-size:9px;line-height:18px;text-align:center;background:rgba(13,16,20,.45);opacity:.55;-webkit-user-select:none;user-select:none}" +
    "#phonebar .pk{position:relative}#phonebar .pkw{position:absolute;right:1px;top:4px;z-index:2;width:20px;height:20px;border-radius:10px;font-size:10px;line-height:20px;text-align:center;background:rgba(13,16,20,.6);opacity:.65;-webkit-user-select:none;user-select:none}#phonebar .pkw.on{opacity:1;background:var(--gold);box-shadow:0 0 0 1.5px rgba(0,0,0,.5)}" +
    "#phonebar .pimg .pwr.lo{top:60%}#phonecard.nw #phonebar .pimg .pwr.lo{top:56%}#phonecard.s3 #phonebar .pimg .pwr.lo{display:none}" +
    "#phonebar .pwr.on{opacity:1;background:var(--gold);box-shadow:0 0 0 1.5px rgba(0,0,0,.5)}#phonecard.s3 #phonebar .pwr{width:16px;height:16px;border-radius:8px;font-size:8px;line-height:16px;left:0}" +
    "#phonebar .pbadges .pbadge+.pbadge{border-top:1px solid rgba(0,0,0,.35)}#phonebar .pbadge.unl{background:#9aa5b1}" +
    "#phonebar .pbadge.sh,#phonebar .pbadge.long{letter-spacing:0}#phonebar .pbadge.long{font-size:9px}" +
    "#phonebar .pimg .nws{position:absolute;left:0;right:0;top:0;font-size:10px;font-weight:800;line-height:1.1;text-align:center;padding:2px 2px 3px;white-space:nowrap;background:rgba(13,16,20,.86);color:var(--gold)}#phonecard.s3 #phonebar .pimg .nws{font-size:8px;padding:1px 1px 2px}" +
    "#phonebar .pbadge{font-size:10px;font-weight:800;letter-spacing:.4px;text-align:center;padding:2px 2px 3px;color:#000;background:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.1}" +
    "#phonebar .pbadge.holo{background:var(--gold)}#phonebar .pbadge.rev{background:var(--blue)}#phonebar .pbadge.non{background:#c9d1da}#phonebar .pbadge.ed{background:#ff9e4a}#phonebar .pbadge.sh{background:#c39bff}#phonebar .pbadge.ball{background:var(--green)}" +
    "#phonebar .pbadge.off{box-shadow:inset 0 0 0 2px var(--red)}" +
    "#phonebar .pimg .sbs{position:absolute;left:0;right:0;top:0;font-size:11px;font-weight:800;line-height:1.1;text-align:center;padding:2px 2px 3px;white-space:nowrap;background:rgba(13,16,20,.86)}#phonebar .pimg .sbs[data-up]{font-size:10px}#phonecard.nw #phonebar .pimg .sbs[data-up]{font-size:9px;padding-left:0;padding-right:0}#phonebar .pimg .sbs.two{top:15px}#phonecard.s3 #phonebar .pimg .sbs{font-size:9px;padding:1px 1px 2px}#phonecard.s3 #phonebar .pimg .sbs.two{top:11px}" +
    "#phonebar .pimg img,#phonebar .pkim img{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;-webkit-user-drag:none}" +
    "#phonepeek{padding:2px 0 8px}#phonepeek img{display:block;width:100%;max-width:360px;margin:0 auto;aspect-ratio:63/88;object-fit:contain;border-radius:10px;background:var(--panel2)}" +
    "#phonebar .pimg img{width:100%;height:100%;object-fit:contain;display:block}" +
    "#phonebar .pmain{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}" +
    "#phonebar .pn{cursor:pointer;line-height:1.15}" +
    "#phonebar .pn b{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:15px;font-weight:700;line-height:1.18}" +
    "#phonebar .pn span{display:block;font-size:11px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px}" +
    "#phonebar .pf{font-size:11px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#phonebar .pf i{font-style:normal;color:var(--gold);font-weight:700}" +
    "#phonebar i.vol{display:inline;padding:0;border:0;background:none;font-size:inherit;font-weight:700;color:var(--faint)}#phonebar i.vol.v4,#phonebar i.vol.v3{color:var(--green)}#phonebar i.vol.v1,#phonebar i.vol.v0{color:var(--red)}" +
    "#phonebar .pf i.ok{color:var(--gold)}#phonebar .pf i.no{color:var(--faint);text-decoration:line-through}#phonebar .pf i.wt{color:var(--faint);animation:tgp 1s ease-in-out infinite alternate}@keyframes tgp{from{opacity:1}to{opacity:.35}}" +
    "#phonebar .ph{display:flex;align-items:center;gap:3px;height:36px;margin-top:auto}" +
    "#phonebar .pi{display:flex;align-items:center;gap:4px;margin-top:5px;min-width:0}" +
    "#phonebar .pt{flex:1;min-width:0;line-height:1.2;padding:0 2px}#phonebar .pt b{display:block;font-size:13.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    "#phonebar .pt span{display:block;font-size:10.5px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#phonebar .pt i{font-style:normal;font-weight:700;color:var(--gold)}" +
    "#phonebar .pt i.no{color:var(--faint);text-decoration:line-through}#phonebar .pt i.wt{color:var(--faint);animation:tgp 1s ease-in-out infinite alternate}" +
    "#phonebar .pi .st{flex:none;width:34px;height:36px}#phonebar .pi .lg{flex:none;width:40px}" +
    "#phonebar .pk .ph,#phonebar .pe .ph{margin-top:0;height:30px}" +
    "#phonebar .tg{flex:1;min-width:0;font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-left:2px}#phonebar .tg i{font-style:normal;margin-right:5px;color:var(--gold)}" +
    "#phonebar .tg i.ok{color:var(--green);font-weight:700}#phonebar .tg i.no{color:var(--faint);text-decoration:line-through}#phonebar .tg i.wt{color:var(--faint);animation:tgp 1s ease-in-out infinite alternate}@keyframes tgp{from{opacity:1}to{opacity:.35}}" +
    "#phonebar .st{flex:1 1 0;min-width:24px;max-width:42px;border:1px solid var(--line);border-radius:8px;height:36px;font-size:16px;display:flex;align-items:center;justify-content:center;color:var(--ink);cursor:pointer}" +
    "#phonebar .pk .st,#phonebar .pe .st{flex:none;width:30px;height:30px;font-size:14px}" +
    // the language button: EN -> JP -> 中 -> EN, the dots are the stops this card has (the filled one is where you are)
    "#phonebar .lg{flex:1.3 1 0;min-width:32px;max-width:54px;border:1.5px solid var(--blue);border-radius:8px;height:36px;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.05;cursor:pointer;background:rgba(109,181,255,.10)}" +
    "#phonebar .lg b{font-size:13px;font-weight:800;color:var(--ink)}#phonebar .lg i{font-style:normal;font-size:7px;letter-spacing:2px;color:var(--blue)}" +
    "#phonebar .lg.jp{border-color:var(--red);background:rgba(255,107,107,.10)}#phonebar .lg.jp i{color:var(--red)}#phonebar .lg.zh{border-color:var(--gold);background:rgba(245,179,1,.10)}#phonebar .lg.zh i{color:var(--gold)}#phonebar .lg.ko{border-color:var(--blue);background:rgba(57,135,229,.10)}#phonebar .lg.ko i{color:var(--blue)}" +
    "#phonebar .lg.one{opacity:.45;cursor:default}" +
    "@keyframes jpp{from{background:#e23b3b}to{background:#ff6a5a}}@keyframes jpe{from{box-shadow:inset 0 0 0 3px #e23b3b}to{box-shadow:inset 0 0 0 3px rgba(226,59,59,.45)}}" +
    "#phonecard.jpmis::after{content:'';position:absolute;inset:3px;border-radius:8px;pointer-events:none;z-index:4;animation:jpe .7s ease-in-out infinite alternate}" +
    "#phonebar .pimg .ptop{position:absolute;left:0;right:0;top:0;z-index:1;display:flex;flex-direction:column}#phonebar .pimg .ptop .nws{position:static}" +
    "#phonebar .pjp{color:#fff;font-size:10px;font-weight:800;line-height:1.15;text-align:center;padding:3px 1px;letter-spacing:.2px;animation:jpp .7s ease-in-out infinite alternate}#phonebar .pjp i{display:block;font-style:normal;font-size:9px}" +
    "#phonecard.s3 #phonebar .pjp{font-size:8px;padding:2px 0;letter-spacing:0}#phonecard.s3 #phonebar .pjp i{font-size:7.5px}#phonecard.nw #phonebar .pjp{font-size:8.5px;letter-spacing:0}" +
    "#phonebar .pt .pjn{font-style:normal;font-size:10px;font-weight:800;color:#fff;border-radius:4px;padding:1px 4px;margin-right:4px;vertical-align:1px;animation:jpp .7s ease-in-out infinite alternate}#phonebar .pt .pjn{display:none}#phonecard.s4 #phonebar .pt .pjn{display:inline-block;flex:none}body:not(.ph-card) #phonebar .pt .pjn{display:inline-block}#phonecard.s6 #phonebar .pt .pjn{font-size:9px;padding:1px 2px;margin-right:3px}" +
    "#phonebar .pjp.jc:not(.jq),#phonebar .pt .pjn.jc{animation:none;background:#6a3fd6}#phonebar .pkim{position:relative}#phonebar .pkj{position:absolute;left:0;top:0;font-style:normal;font-size:9px;font-weight:800;line-height:1;color:#fff;background:#6a3fd6;border-radius:4px 0 4px 0;padding:2px 4px}" +
    "#phonebar .lg.mis{border-color:#e23b3b;animation:jpp .7s ease-in-out infinite alternate}#phonebar .lg.mis b,#phonebar .lg.mis i{color:#fff}" +
    "#phonebar .st.on{color:var(--gold);border-color:var(--gold)}" +
    "#phonebar .sn{flex:none;font-size:10px;color:var(--faint);min-width:22px;text-align:center}" +
    // printing chips (Holo / Reverse / Poké Ball...): one tap reprices the pills; gold = the printing the pills show
    "#phonebar .pp{display:grid;grid-template-columns:repeat(auto-fit,minmax(58px,1fr));gap:4px;margin:2px 0 1px}" +
    "#phonebar .pq{display:flex;flex-direction:column;align-items:center;justify-content:center;min-width:0;height:29px;border:1.5px solid var(--line);border-radius:8px;color:var(--ink);cursor:pointer;line-height:1.1;padding:0 2px}" +
    "#phonebar .pq b{font-size:11px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}#phonebar .pq i{font-style:normal;font-size:10px;color:var(--dim);font-variant-numeric:tabular-nums}" +
    "#phonebar .pp.n4 .pq b{font-size:10px;letter-spacing:-.2px}#phonebar .pp.n4 .pq i{font-size:9.5px}" +
    "#phonebar .pq.on{background:var(--gold);border-color:var(--gold);color:#000}#phonebar .pq.on i{color:#000}" +
    "#phonebar .pq.rd:not(.on){border-style:dashed;border-color:var(--gold)}" +
    "#phonebar .pmiss{font-size:10.5px;color:var(--red);line-height:1.2;margin:1px 0}" +
    // condition pills: a sideways scroller, about two at a time; swipe for MP / HP / DMG
    "#phonebar .prow{display:flex;gap:5px;margin-top:6px;overflow-x:auto;scroll-snap-type:x proximity;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding-bottom:1px}" +
    // the tiles beside the picture: two rows, two columns in sight, DMG in the third column
    "#phonebar .pc>.prow{flex:1;min-width:0;margin-top:0;display:grid;grid-template-rows:repeat(2,var(--pr,56px));grid-auto-flow:column;grid-auto-columns:calc((100% - 5px) / 2);gap:3px 5px;padding-bottom:0}" +
    "#phonebar .pc>.prow .pb{height:var(--pr,56px);flex:none}#phonebar .pc>.prow .pb small{line-height:1.05}" +
    "#phonebar .pc>.prow.zp{grid-auto-columns:100%}" +
    "#phonebar .pc>.prow:has(.pb[data-c=SEALED]){grid-auto-columns:100%}#phonecard:not(.s4) #phonebar .pc>.prow .pb[data-c=SEALED]{grid-row:1/-1;height:100%}" +   // sealed: its one bid takes the room of all four
    // docked (wide and low): the lot mirrored above. The prices stay in two rows and the picture grows with the width
    // (Derek, 2026-12-16: "bigger overlay has smaller image, the image needs to get bigger"; docked used to shrink it to 56 px)
    "#phonemir{display:none}body.ph-dock.ph-card #phonemir:not(:empty){display:block;font-size:12px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:2px 0 1px}" +
    "body.ph-dock.ph-card.ph-lots #phonemir{display:block;height:20px;box-sizing:border-box;line-height:17px;padding:2px 0 1px}#phonemir b{color:var(--gold);font-size:14px}#phonemir .me{color:var(--green);font-style:normal;font-weight:700}#phonemir i{font-style:normal}" +
    "#phonebar .prow::-webkit-scrollbar{display:none}" +
    "#phonebar .pb{flex:0 0 70px;min-width:0;overflow:hidden;scroll-snap-align:start;display:flex;flex-direction:column;align-items:center;justify-content:center;height:66px;border:1.5px solid var(--gold);border-radius:9px;background:rgba(245,179,1,.10);line-height:1.1;cursor:pointer;padding:0 2px;box-sizing:border-box}" +
    "#phonebar .pb em{font-style:normal;font-size:11px;font-weight:800}#phonebar .pb em sup{font-size:8px;color:var(--gold);margin-left:2px;vertical-align:2px}" +
    "#phonebar .pb b{font-size:21px;line-height:1;font-weight:800;color:var(--gold);font-variant-numeric:tabular-nums;white-space:nowrap}#phonebar .pb b.l{font-size:16px}#phonebar .pb b.xl{font-size:13px}" +
    "#phonebar .pb small{font-size:10px;color:var(--dim);font-variant-numeric:tabular-nums;white-space:nowrap;line-height:1.15;max-width:100%;overflow:hidden;text-overflow:ellipsis}" +
    // the condition the Whatnot lot says (its seller line): solid, so the right tile is the easy one to hit
    "#phonebar .pb.lot{background:rgba(245,179,1,.30);border-width:2px}" +
    "#phonebar .prow.zp .pb{flex:1 1 0;max-width:140px}" +
    "#phonebar .pb small i{font-style:normal;color:var(--faint);margin-right:3px}" +
    "#phonebar .pb em .pnm{font-weight:700;font-size:10px}#phonebar .pb small .ppm{color:var(--ink)}#phonebar .pb small i.pof{margin:0 2px}#phonebar .pb small.pby i.pof{color:var(--gold);font-style:normal;font-weight:600}#phonecard.nof #phonebar .pb small.pby{letter-spacing:-.35px}#phonecard.nof #phonebar .pb small.pby i.pof{font-size:inherit;margin:0 1px}" +
    "#phonebar .zl.z1{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px}" +
    "#phonebar .prow.zp .pb em{color:var(--gold)}#phonebar .prow.zp .pb.alt{border-style:dashed;background:none}#phonebar .prow.zp .pb.alt em,#phonebar .prow.zp .pb.alt b{color:var(--dim)}" +
    "#phonebar .prow.dim .pb{opacity:.45;border-style:dashed}#phonebar .pb.wait{opacity:.55}#phonecard.pre #phonebar .pb:not(.fl){border-color:#2dd4bf;background:rgba(45,212,191,.13)}" +
    // the ribbon is painted over the condition label and takes no room: the label's own text only turns invisible, so not
    // even a line inside a button shifts (phone-check 25 compares every box with and without it)
    "#phonecard.pre #phonebar .pb:not(.fl):not(.wait) em{position:relative;color:transparent!important}#phonecard.pre #phonebar .pb:not(.fl):not(.wait) em *{color:transparent!important}" +
    "#phonecard.pre #phonebar .pb:not(.fl):not(.wait) em::after{content:attr(data-pb) ' PRE-BID';position:absolute;left:50%;top:-1px;bottom:-1px;width:200px;transform:translateX(-50%);display:flex;align-items:center;justify-content:center;white-space:nowrap;background:#2dd4bf;color:#04211d;font-size:8px;font-weight:800;letter-spacing:0;pointer-events:none}" +
    "#phonecard.pre.nw #phonebar .pb:not(.fl):not(.wait) em::after{content:attr(data-pb) ' PRE';font-size:8px}" +
    "#phonebar .pb.fl.bad{background:var(--red);border-color:var(--red)}#phonebar .pb.fl{background:var(--green);border-color:var(--green)}#phonebar .pb.fl b{color:#000;font-size:12px}#phonebar .pb.fl em,#phonebar .pb.fl small{color:#000!important}" +
    "#phonebar .pks{flex:0 0 52px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;border:1.5px dashed var(--line);border-radius:7px;cursor:pointer;color:var(--dim);font-size:10px}#phonebar .pks b{font-size:18px}" +
    "#phonebar .pki .pkz{color:var(--gold);font-weight:700}" +
    "#phonebar .pk{padding:3px 0 2px}#phonebar .pkh{font-size:10.5px;color:var(--dim)}#phonebar .pkh b{color:var(--gold);font-size:12px;margin-right:4px}" +
    "#phonebar .pkrow{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;padding:3px 0 1px;scroll-snap-type:x proximity}#phonebar .pkrow::-webkit-scrollbar{display:none}" +
    "#phonebar .pki{flex:0 0 74px;width:74px;min-width:0;overflow:hidden;box-sizing:border-box;scroll-snap-align:start;display:flex;flex-direction:column;gap:1px;cursor:pointer;border:1.5px solid var(--line);border-radius:7px;padding:3px}" +
    "#phonebar .pki.g{border-color:var(--gold)}#phonebar .pkim{display:block;width:100%;height:92px;border-radius:4px;overflow:hidden;background:var(--panel2)}" +
    "#phonebar .pkim img{width:100%;height:100%;object-fit:contain;display:block}" +
    "#phonebar .pki em{font-style:normal;font-size:10px;font-weight:700;line-height:1.15;color:var(--ink);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}" +
    "#phonebar .pki small{font-size:9px;color:var(--dim);line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#phonebar .pki .pkp{color:var(--gold)}#phonebar .pki .pkf{color:var(--ink);font-weight:600}" +
    "#phonebar .pe{display:flex;align-items:center;gap:8px;padding:6px 0}#phonebar .pe>div:first-child{flex:1;min-width:0}" +
    "#phonebar .pe b{font-size:14px}#phonebar .pe span{display:block;font-size:12px;color:var(--dim);line-height:1.35}#phonebar .ptools{display:flex;gap:6px}" +
    // reading bar: gold, spinner, timer; the card under it dims and takes no taps until the reply
    // scan state on the card's edge (no bar): read = fast gold pulse, check = slow gold breathing, done = green flash, again = red
    "#phonecard{border-radius:10px;padding:2px 3px;margin:0 -3px}" +
    // goals (Derek, 2026-12-16: "green line is too subtle, it should tell me if it's budget based or profit based"): one
    // labeled line, profit made of the goal and the budget room, each over its own bar; the first thing a shrunk card drops
    "#phonegoal{display:flex;gap:8px;height:11px;font-size:9px;line-height:10px;color:var(--dim);margin:1px 0 2px;pointer-events:none;font-variant-numeric:tabular-nums}" +
    "#phonegoal .g{flex:1 1 auto;min-width:0;position:relative;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#phonegoal .g b{font-weight:700}" +
    "#phonegoal .g:before{content:'';position:absolute;left:0;right:0;bottom:0;height:2px;border-radius:1px;background:rgba(255,255,255,.12)}" +
    "#phonegoal .g i{position:absolute;left:0;bottom:0;height:2px;border-radius:1px;display:block}#phonegoal .g u{position:absolute;bottom:-1px;width:1px;height:4px;background:var(--dim);text-decoration:none}" +
    "#phonegoal .gp b{color:#5fd6a0}#phonegoal .gp i{background:#33a876}#phonegoal .gb b{color:#d4a72c}#phonegoal .gb i{background:#d4a72c}" +
    "#phonegoal .gd{font-size:inherit}#phonegoal em.gw{font-style:normal}#phonegoal em{font-style:normal}#phonegoal em.gm{color:#c9d1d9}#phonegoal.t1 .go:before,#phonegoal.t2 .go:before,#phonegoal.t3 .go:before{content:'/'}#phonegoal.t1 .gw,#phonegoal.t2 .gw,#phonegoal.t2 .gm,#phonegoal.t3 .gw,#phonegoal.t3 .gl,#phonegoal.t3 .gm,#phonegoal.tight .gm,#phonegoal.tight .gd,#phonegoal.tight .gw,#phonegoal.tight .gl{display:none}#phonegoal .gs{flex:none}#phonegoal .gs:before{display:none}#phonegoal .gs.lo b{color:#5fd6a0}#phonegoal .gs.mid b{color:#d4a72c}#phonegoal .gs.hi b{color:#ff6b6b}" +
    "#phonegoal .gb.w b{color:#ff6b6b}#phonegoal .gb.w i{background:#e66767}#phonegoal.won .gp i{box-shadow:0 0 6px #5fd6a0;background:#5fd6a0}" +
    "#phonecard.s1 #phonegoal{display:none!important}" +
    "#phonebar .pt .pcomp{display:block;font-size:11.5px;color:#f0c674;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}#phonecard.s2 #phonebar .pt .pcomp:not(.over){display:none}#phonebar .pt .pcomp.over{white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}#phonecard.s2 #phonebar .pt .pcomp.over{display:block;white-space:nowrap}#phonecard.s3 #phonebar .pt .pcomp:not(.over),#phonecard.s6 #phonebar .pt .pcomp.over{display:none}" +
    "#phonebar .pb em{white-space:nowrap}#phonecard.nw #phonebar .pb em sup{display:none}#phonecard.nw #phonebar .pimg{width:64px;height:90px}#phonecard.nof #phonebar .pb small i.pof{font-size:0;margin:0 1.5px}#phonecard.emt.s4:not(.s6) #phonebar .pb{padding:0}#phonecard.emt.s4:not(.s6) #phonebar .pb em{font-size:8.5px;letter-spacing:-.3px}#phonecard.emt.s4:not(.s6) #phonebar .pb em .pnm{font-size:7.5px;letter-spacing:-.4px}#phonecard.nw #phonebar .pb small i{margin-right:2px}" +
    "#phonecard.nw #phonebar .pb b{font-size:16px}#phonecard.nw #phonebar .pb b.l{font-size:13px}#phonecard.nw #phonebar .pb b.xl{font-size:11px}#phonecard.nw #phonebar .pb small{font-size:9px}#phonecard.nw #phonebar .pb em{font-size:10px}" +
    // shrink by rank (fitLevel): each step hides the next least important part; s1..s6 are cumulative
    "#phonebar .pps{display:none;font-style:normal;font-size:9.5px;font-weight:800;color:#000;background:var(--dim);border-radius:4px;padding:1px 4px;margin-right:5px;vertical-align:2px;letter-spacing:.2px}" +
    "#phonebar .pt i.pps{color:#000;flex:none}#phonebar .pps.holo{background:var(--gold)}#phonebar .pps.rev{background:var(--blue)}#phonebar .pps.non{background:#c9d1da}#phonebar .pps.ball{background:var(--green)}" +
    "#phonecard.s1 #phonestat,#phonecard.s1 #phonemir,#phonecard.s1 #phonemore{display:none!important}" +
    // the printing chips never drop (Derek, 2026-12-17, Ditto 63: shrunk, he could not see normal vs reverse holo and nearly bid the wrong price);
    // they only get flatter: one line from s1, 20 px from s3, and their own row under the one-line card at s6
    "#phonecard.s1 #phonebar .pq{height:22px;flex-direction:row;gap:4px}#phonecard.s1 #phonebar .pq b{flex:none;max-width:72%}#phonecard.s1 #phonebar .pq i{min-width:0;overflow:hidden;white-space:nowrap;text-overflow:clip}#phonecard.s1 #phonebar .pp:has(.pq:nth-child(3)) .pq i{display:none}#phonecard.s1 #phonebar .pp:has(.pq:nth-child(3)) .pq b{max-width:100%}#phonecard.s1 #phonebar .pp{margin:1px 0 0;gap:3px}" +
    "#phonecard.s3 #phonebar .pq{height:20px;border-width:1px;border-radius:6px}#phonecard.s3 #phonebar .pq b{font-size:10.5px}#phonecard.s3 #phonebar .pq i{font-size:9.5px}" +
    "#phonecard.s6 #phonebar{flex-wrap:wrap;row-gap:2px}#phonecard.s6 #phonebar>.pp{display:grid;order:3;flex:1 1 100%;margin:0}#phonecard.s6 #phonebar .pq{height:18px}" +
    "#phonecard.s2 #phonebar .pi .lg,#phonecard.s2 #phonebar .pi .st,#phonecard.s2 #phonebar .pt span{display:none}#phonecard.s2 #phonebar .pi{margin-top:3px}" +
    // the way back to the other results stays at every size (Derek, 2027-01-01: "the ability to see search results after you're
    // already on a specific card page ... it forces me to expand my module at times to find that button again"): small, in the
    // name line's own height, so no line is added
    "#phonecard.s2 #phonebar .pi .st[data-t=choices]{display:flex;width:24px;height:15px;min-width:0;border:0;border-radius:4px;background:var(--panel2);font-size:13px;line-height:15px;align-self:center}#phonecard.s6 #phonebar .pi .st[data-t=choices]{display:none}" +   // not on the one-line card: there it sat under the bid tile at 205 px and a tap filled a bid (QA)
    "#phonecard.s3 #phonebar .pb small{display:none}#phonecard.s3 #phonebar .pc>.prow{grid-template-rows:repeat(2,36px)}#phonecard.s3 #phonebar .pc>.prow .pb{height:36px}" +
    "#phonecard.s3 #phonebar .pimg{width:54px;height:75px}#phonecard.s3 #phonebar .pbadge{font-size:8px;padding:1px 1px 2px;letter-spacing:0}#phonecard.s3 #phonebar .pb b{font-size:17px}" +
    "#phonecard.s4 #phonebar .pimg{display:none}#phonecard.s4 #phonebar .pps{display:inline-block}#phonecard.s4 #phonebar .pt{display:flex;align-items:center;flex-wrap:wrap}#phonecard.s4 #phonebar .pt b{flex:1;min-width:0}#phonecard.s4 #phonebar .pt span{flex:1 1 100%}#phonecard.s4 #phonebar .pmiss{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    "#phonecard.s4 #phonebar .pc>.prow{grid-template-rows:36px;grid-auto-columns:calc((100% - 15px) / 4)}#phonecard.s4 #phonebar .pc>.prow.zp{grid-auto-columns:calc((100% - 5px) / 2)}" +
    "#phonecard.s4 #phonebar .pb em{font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}#phonecard.s4 #phonebar .pb b{font-size:15px}#phonecard.s4 #phonebar .pb b.l{font-size:13px}#phonecard.s4 #phonebar .pb b.xl{font-size:11px}" +
    "#phonecard.s5 #phonealert:not(:has(.pwarn)),#phonecard.s6 #phonealert,#phonecard.s5 #phonebar .pmiss{display:none!important}" +
    "#phonecard.s6 #phonebar{display:flex;align-items:center;gap:6px}#phonecard.s6 #phonebar>*{display:none}#phonecard.s6 #phonebar>.pi{display:flex;order:1;flex:1;min-width:0;margin-top:0}#phonecard.s6 #phonebar>.pc{display:block;order:2;flex:none;padding:0}" +
    "#phonecard.s6 #phonebar .pc>.prow{display:flex;margin:0}#phonecard.s6 #phonebar .pb:not(.pri){display:none}" +
    "#phonecard.s6 #phonebar .pb.pri{flex-direction:row;gap:5px;height:34px;padding:0 8px;width:auto}#phonecard.s6 #phonebar .pb.pri b{font-size:18px}#phonecard.s6 #phonebar .pb.pri em{font-size:11px}" +
    "#phonecard.s6 #phonebar .pt{min-width:72px}#phonecard.s6 #phonebar .pt b{font-size:13px}#phonecard.s6 #phonebar .pb.pri em sup{display:none}#phonecard.s6 #phonebar .pb.pri{height:30px;padding:0 6px}#phonecard.s6 #phonebar .pb.pri b{font-size:17px}#phonecard.s6 #phonebar .pb.pri b.xl,#phonecard.s6 #phonebar .pb.pri b.l{font-size:14px}" +
    "#phonecard.s6 #phonebar .prow{padding-bottom:0}#phonecard.s5{padding:0 3px}.searchrow:has(#phonecard.s5){padding:0!important}.wrap:has(#phonecard.s5){padding-top:0!important;padding-bottom:0!important}" +
    "#phonecard.sc-read{animation:scRead .6s ease-in-out infinite}@keyframes scRead{0%,100%{box-shadow:inset 0 0 0 2px #f5b301,inset 0 0 12px rgba(245,179,1,.45)}50%{box-shadow:inset 0 0 0 2px rgba(245,179,1,.2)}}" +
    "#phonecard.sc-check{animation:scCheck 1.6s ease-in-out infinite}@keyframes scCheck{0%,100%{box-shadow:inset 0 0 0 2px #f5b301}50%{box-shadow:inset 0 0 0 2px rgba(245,179,1,.15)}}" +
    "#phonecard.sc-done{animation:scDone 1.3s ease-out 1}@keyframes scDone{0%,40%{box-shadow:inset 0 0 0 3px #5fd6a0,inset 0 0 14px rgba(95,214,160,.5)}100%{box-shadow:inset 0 0 0 2px rgba(95,214,160,0)}}" +
    "#phonecard.sc-again{box-shadow:inset 0 0 0 2px #ff6b6b;animation:scAgain .45s 2}@keyframes scAgain{50%{box-shadow:inset 0 0 0 3px #ff6b6b,inset 0 0 14px rgba(255,107,107,.55)}}" +
    // late lines at a dragged size (fitLevel): measured without them first (.core), then dropped by rank, the bids untouched
    "#phonecard.core #phonestat,#phonecard.core #phonealert,#phonecard.core #phonebar .pt .pcomp{display:none!important}" +
    "#phonecard.x1 #phonestat{display:none!important}#phonecard.x2 #phonebar .pt .pcomp:not(.over){display:none!important}#phonecard.x2 #phonebar .pt .pcomp.over{display:block;white-space:nowrap}" +
    "#phonecard.x3 #phonebar .pt:has(.pcomp.over)>span:not(.pcomp){display:none}#phonecard.x3:not(.x4) #phonebar .pi:has(.pcomp.over)>.lg,#phonecard.x3:not(.x4) #phonebar .pi:has(.pcomp.over)>.st{display:none}#phonecard.x4 #phonebar .pt:has(.pcomp.over)>span:not(.pcomp){display:block}#phonecard.x4.s2 #phonebar .pt:has(.pcomp.over)>span:not(.pcomp){display:none}" +
    "#phonecard.x4 #phonebar .pt .pcomp.over{display:none!important}#phonebar .pt .pov{display:none;font-style:normal;color:#f0c674;margin-right:3px}#phonecard.x4 #phonebar .pt .pov,#phonecard.s6 #phonebar .pt .pov{display:inline}" +
    "#phonecard.x5 #phonebar .pi .lg,#phonecard.x5 #phonebar .pi .st,#phonecard.x5:not(.s6) #phonebar .pt span{display:none!important}#phonecard.x5 #phonebar .pi{margin-top:3px}" +
    // one line: the button first and whole (a cut "bid $17" could not be tapped, QA on PR 223), the words give way
    "#phonecard.x5 #phonealert{flex-wrap:nowrap;gap:0 6px;white-space:nowrap;overflow:hidden;height:22px;padding:0;margin:0}#phonecard.x5 #phonealert:not(:has(button,.pwarn)){height:17px}#phonecard.x5 #phonealert>span{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis}#phonecard.x5 #phonealert>.na{flex-shrink:4;order:1}" +
    "#phonecard.x5 #phonealert .palt{border:none;margin:0;padding:0;flex:1 1 0}#phonecard.x5 #phonealert button{flex:none;order:-1;padding:0 9px;font-size:12px;line-height:20px;height:22px;box-sizing:border-box}#phonecard.x5 #phonealert .pwarn{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;font-size:11px;line-height:20px;padding:0 6px;margin:0;border-radius:5px}" +
    "#phonecard{position:relative}#phonecard.x6:not(.s6):has(#phonealert:not(:empty)) #phonebar .pt{max-width:34%}#phonecard.x6:not(.s6) #phonealert{position:absolute;right:3px;top:var(--py,0);width:64%;height:22px;align-items:center;background:var(--bg,#0b0d10);z-index:2}" +
    "#phonecard.x7.s6 #phonebar .pc>.prow .pb.pri{height:28px}#phonecard.x7.s6 #phonebar{row-gap:1px}#phonecard.x7.s6 #phonebar .pq{height:17px}#phonecard.x7.s6 #phonebar .pp{grid-template-columns:none!important;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:2px}" +
    "#phonecard.shake{animation:phsh .3s 2}@keyframes phsh{25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}" +
    "#phonecard.reading:not(.partial) #phonebar{opacity:.35;filter:grayscale(.6)}#phonecard.reading:not(.partial) #phonealert{opacity:.4}" +
    "#phonestat{font-size:10.5px;color:var(--dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:1px 0 2px;cursor:pointer}#phonestat:empty{display:none}#phonestat a{color:var(--blue)}#phonestat .bad{color:var(--red)}";
  // The full view, lean (Derek, 2026-11-30: "on mobile I just want the prices and to know they were recently updated"): one
  // line a condition (condition, price with its ✓ age, max bid, net); the reading line under each row, the NM bid table, the
  // speed and sale lines move under "details"; no "+ add" (the phone has no cart) and no % column. A row whose estimate is
  // far from TCGplayer's market keeps its amber line, details or not.
  css.textContent +=
    "body.phone .condgrid{grid-template-columns:auto auto minmax(72px,1fr) auto;gap:5px 6px;min-width:0}" +
    "body.phone .detail .ovr{flex-wrap:wrap;row-gap:4px}body.phone .detail .ovrin{min-width:0}" +
    "body.phone .condgrid .pc,body.phone .condgrid .cadd,body.phone .condgrid .hadd{display:none!important}" +
    "body.phone .condgrid .mgm{display:block!important}" +   // % of market under the net, since the % column is hidden
    "body.phone .condgrid .bd.cpy{font-size:20px;padding:11px 6px}" +
    "body.phone:not(.ph-det) .detail .maxbid,body.phone:not(.ph-det) .condgrid .cdet:not(.warn){display:none!important}" +
    // the full view, bids first like the desktop (2026-12-22): the small card's bids and chips are not repeated above the open
    // card's own, no empty rows, and the five max bids come before "your bid" and the profit steps
    "body.ph-list #phonebar:not(:has(.pb[data-c=SEALED])) .pc,body.ph-list #phonebar .pp,body.ph-list #phonegoal,body.ph-list #phonemir,body.ph-list #phonestat{display:none!important}body.ph-list #sug:empty{display:none}body.ph-list #autoline{height:auto!important;min-height:0!important}" +
    "body.phone .condgrid .bd.cpy.lot:not([data-fl]){background:var(--gold);border-color:var(--gold);color:#14181d!important}" +   // the lot's condition stays the solid one here too
    "body.phone .detail .dh{display:flex;flex-direction:column}body.phone .detail .dh .condgrid{order:1}body.phone .detail .dh .livenote{order:2}body.phone .detail .dh .ovr{order:3;margin-top:12px!important}body.phone .detail .dh .ovrgo{order:4}body.phone .detail .dh .tcglink,body.phone .detail .dh .phdet{order:5;align-self:flex-start}body.phone .detail .dh .zhrow{order:6}" +
    ".phdet{display:inline-block;margin:8px 0 2px;padding:6px 2px;font-size:12px;color:var(--dim);cursor:pointer;text-decoration:underline dotted;text-underline-offset:2px}";
  document.head.appendChild(css);
  document.body.classList.add("phone");
  // "details ▾" under each open card's grid
  const addDet = () => { for (const g of document.querySelectorAll("#results .card.open .condgrid")) { const host = g.parentNode; if (host.querySelector(".phdet")) continue;
    const a = document.createElement("a"); a.className = "phdet"; a.textContent = document.body.classList.contains("ph-det") ? "less ▴" : "details ▾";
    a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const on = document.body.classList.toggle("ph-det"); document.querySelectorAll(".phdet").forEach((x) => (x.textContent = on ? "less ▴" : "details ▾")); sizeSoon(); };
    const after = host.querySelector(".tcglink") || g; after.parentNode.insertBefore(a, after.nextSibling); } };
  new MutationObserver(() => addDet()).observe(document.getElementById("results") || document.body, { childList: true, subtree: true });
  // The browser's own zoom is off: a width change of the panel left the page magnified ~2.5x on the phone (Derek,
  // 2026-10-23). Scale 1, always; the size of the contents is ours to set (pinch, below).
  { let vp = document.querySelector('meta[name="viewport"]'); if (!vp) { vp = document.createElement("meta"); vp.name = "viewport"; document.head.appendChild(vp); }
    vp.content = "width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=1,user-scalable=no"; }
  css.textContent += "html{-webkit-text-size-adjust:100%;text-size-adjust:100%}body.phone{touch-action:pan-x pan-y}";

  // ---------------------------------------------------------------- pinch: the size of the panel's contents (Derek, 2026-10-23)
  // Two fingers apart = bigger, together = smaller (60% to 200%, remembered). Pinching together past the smallest size
  // folds the panel into the READ pill (and keeps the size it had).
  const ZMIN = 0.6, ZMAX = 2.0;   // 2.0 (was 1.6; Derek, 2026-12-09: "sometimes lots bigger")
  let ZOOM = 1; try { ZOOM = Math.min(ZMAX, Math.max(ZMIN, +localStorage.getItem("cardcomp_phone_zoom") || 1)); } catch (_) {}
  const applyZoom = () => { document.documentElement.style.zoom = String(ZOOM); lastH = 0; sizeSoon(); };
  P.zoom = () => ZOOM;
  if (ZOOM !== 1) document.documentElement.style.zoom = String(ZOOM);
  let PINCH = null;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  document.addEventListener("touchstart", (e) => { if (e.touches.length === 2) PINCH = { d0: dist(e.touches), z0: ZOOM, fold: false }; }, { passive: true, capture: true });
  document.addEventListener("touchmove", (e) => {
    if (!PINCH || e.touches.length !== 2) return;
    e.preventDefault();
    const z = PINCH.z0 * dist(e.touches) / PINCH.d0;
    PINCH.fold = z < ZMIN * 0.85;
    const nz = Math.round(Math.min(ZMAX, Math.max(ZMIN, z)) * 100) / 100;
    if (nz !== ZOOM) { ZOOM = nz; applyZoom(); }
  }, { passive: false, capture: true });
  const pinchEnd = (e) => {
    if (!PINCH || e.touches.length >= 2) return;
    const p = PINCH; PINCH = null;
    if (p.fold) { ZOOM = p.z0; applyZoom(); try { A.collapse(); } catch (_) {} }   // pinched shut: into the READ pill, size as it was
    try { localStorage.setItem("cardcomp_phone_zoom", String(ZOOM)); } catch (_) {}
  };
  document.addEventListener("touchend", pinchEnd, { capture: true });
  document.addEventListener("touchcancel", pinchEnd, { capture: true });
  document.addEventListener("click", (e) => { const a = e.target && e.target.closest && e.target.closest("#autoline"); if (a && !e.target.closest("a,select,.modes,.rn")) { a.classList.toggle("full"); sizeSoon(); } });

  // ---------------------------------------------------------------- the compact card (Derek, 2026-10-23: "show me the card picture", PalletTrade's layout)
  // Picture on the left; name, set and number; a table of NM / LP / MP / HP with the price bids use and the max bid as
  // a button. The card shown: the one stepped to with ‹ ›, else the open card, else the best guess of the last
  // reading, else the top result of a typed search (never the default list). The rows mirror that card's real
  // condition grid: the card is opened in the (hidden) results, and each bid button taps the grid's own button, so the
  // numbers, the cascade from verified prices, the lot label and the log are the same as in the full view.
  let wrapEl = null, FLASH = null, CUR = -1, OPENED = null, PICKED = false;
  // A read is only priced straight away when it is sure (Derek, 2026-10-23: "sometimes the wrong card is delivered"):
  // an exact strong match (✓ auto) or the text read and the picture agreeing (auto + picture). Otherwise the small card
  // shows the likely cards to pick from, best guess first; picking one prices it (≡ goes back to the choices).
  const fromRead = () => /·\s*auto\s*$/.test((($("#status") || {}).textContent || "").trim());
  const sureCard = (c) => !!c && c.classList.contains("autosug") && (c.classList.contains("byboth") || !!c.querySelector(".autobadge.strong"));
  let SHOW_PICK = false;   // ≡: the likely cards as pictures, whatever the read said (Derek picks one; replaces the ‹ › steps)
  const needPick = () => MODE === "card" && (SHOW_PICK || (fromRead() && CUR < 0 && !PICKED && !sureCard($("#results .card.autosug"))));
  function wrap() {
    if (wrapEl && wrapEl.isConnected) return wrapEl;
    const sr = $(".searchrow"); if (!sr) return null;
    wrapEl = document.createElement("div"); wrapEl.id = "phonecard";
    wrapEl.innerHTML = '<div id="phonegoal"></div><div id="phonemir"></div><div id="phonebar"></div><div id="phonealert"></div><div id="phonestat"></div><div id="phonemore" style="display:none"></div>';
    sr.insertBefore(wrapEl, sr.firstChild);
    // a tap on the dimmed card while a read runs is not lost silently (Derek, 2026-10-29: "failed 5x in a row" with no
    // taps logged): the bar shakes and says still reading; the old card's bid is not sent
    wrapEl.addEventListener("click", (e) => {
      if (!wrapEl.classList.contains("reading") || wrapEl.classList.contains("partial") || !e.target.closest("#phonebar")) return;
      e.preventDefault(); e.stopPropagation(); shake();
    }, true);
    // double-tap a card picture to see it large, tap again to hide it (Derek, 2026-11-04: "holding is not behaving: it
    // closes the panel; maybe a double tap"; a hold read as the pinch that folds the panel). A single tap on the small
    // card's picture does nothing (it no longer opens the full view, 🔍 does); in the "Which card?" pickers a tap still
    // picks, and a second tap right after shows the picked card large.
    let peekEl = null, lastTapAt = 0;
    const hiRes = (u) => String(u).replace(/_200w\.jpg/, "_400w.jpg").replace(/(images\.pokemontcg\.io\/[^?]*?)(_hires)?\.png/, "$1_hires.png");
    const peekHide = () => { if (peekEl) { peekEl.remove(); peekEl = null; sizeSoon(); } };
    const peekShow = (src) => {
      peekHide();
      peekEl = document.createElement("div"); peekEl.id = "phonepeek"; peekEl.innerHTML = '<img alt="">';
      const big = peekEl.querySelector("img"); big.onerror = () => { if (big.getAttribute("src") !== src) big.src = src; }; big.src = hiRes(src);
      wrapEl.insertBefore(peekEl, wrapEl.firstChild); sizeSoon();
    };
    P.peekHide = peekHide;
    wrapEl.addEventListener("click", (e) => {
      if (peekEl && e.target.closest("#phonepeek")) { e.preventDefault(); e.stopPropagation(); peekHide(); return; }
      if (e.target.closest(".pki")) { lastTapAt = Date.now(); if (peekEl) peekHide(); return; }   // a pick; a tap on the picked card's picture right after shows it large
      if (e.target.closest(".pwr")) { e.preventDefault(); e.stopPropagation(); lastTapAt = 0; P.wrongTap(); return; }   // RECOG "wrong results" mark: never the large picture
      if (e.target.closest(".pjp.jc")) { e.preventDefault(); e.stopPropagation(); return; }   // RECOG the "JAPANESE" band is a label: a tap on it does nothing
      if (e.target.closest(".pjp")) { e.preventDefault(); e.stopPropagation(); if (READ_JP) READ_JP.off = true; touched(); paintBar(); return; }   // RECOG a tap on the red band: "it is English", the Japanese warning ends
      const t = e.target.closest(".pimg");
      if (!t) { if (peekEl) peekHide(); return; }
      e.preventDefault(); e.stopPropagation();
      const now = Date.now(), im = t.querySelector("img");
      if (now - lastTapAt < 400 && im && im.getAttribute("src")) { lastTapAt = 0; if (peekEl) peekHide(); else peekShow(im.getAttribute("src")); }
      else lastTapAt = now;
    }, true);
    wrapEl.addEventListener("contextmenu", (e) => { if (e.target.closest(".pimg, .pkim")) e.preventDefault(); });
    wrapEl.querySelector("#phonestat").onclick = (e) => {
      if (NOTE && (NOTE.act === "wait" || NOTE.act === "done") && NOTE.until > Date.now()) return;   // a tap on a pre-bid line never changes the view
      if (e.target.closest("a.fr")) { e.preventDefault(); if (P.lastFrame && typeof zoom === "function") { setMode("list"); zoom(P.lastFrame); } return; }
      setMode("list");
    };
    return wrapEl;
  }
  const money = (v) => "$" + (v >= 1000 ? Math.round(v).toLocaleString("en-US") : v >= 100 ? v.toFixed(0) : v.toFixed(2));
  // The number typed or read is not this card's: the card is likely not in the catalog (under $1.50, or not on
  // TCGplayer), and what is shown is only the closest by name. Said plainly instead of pricing a wrong card silently.
  const dePad = (x) => String(x || "").toLowerCase().replace(/^([a-z]*)0+(\d)/, "$1$2");
  function notExact(r) {
    const q = ($("#q") && $("#q").value || "").trim(); if (!q) return "";
    const nums = q.split(/\s+/).map((t) => t.split("/")[0]).filter((t) => /\d/.test(t) && /^[a-z]{0,6}\d{1,4}[a-z]?$/i.test(t) && !/^(19|20)\d\d$/.test(t));
    if (!nums.length) return "";
    const mine = dePad(r.num);
    if (nums.some((t) => dePad(t) === mine)) return "";
    return `no card #${nums[0].toUpperCase()} in the catalog (likely under $1.50 or not on TCGplayer): closest by name`;
  }
  const cands = () => Array.from(document.querySelectorAll("#results .card")).slice(0, 16);
  function focusCard() {
    const list = cands();
    if (CUR >= 0 && list[CUR]) return list[CUR];
    if (FORCE_ID) { const f = list.find((c) => c.dataset.id === FORCE_ID); if (f) return f; }
    const open = $("#results .card.open"); if (open) return open;
    const q = $("#q"), typed = q && q.value.trim();
    return $("#results .card.autosug") || (typed ? list[0] : null);
  }
  // open the shown card in the hidden results so its condition grid exists; close the one this view opened before
  function ensureOpen(card) {
    if (OPENED && OPENED !== card && OPENED.isConnected && OPENED.classList.contains("open")) { const r = OPENED.querySelector(".row"); if (r) r.click(); }
    OPENED = null;
    if (card && !card.classList.contains("open")) { const r = card.querySelector(".row"); if (r) { r.click(); OPENED = card; } }
  }
  const SHOW = ["NM", "LP", "MP", "HP", "DMG"];
  const GRID_FIX_AT = {};   // card id -> when the grid was last redrawn to match the printing chip
  const USER_PRINT = {};   // card id -> printing Derek picked on the small card
  // Read as Japanese with no number seen (Derek, 2026-12-18: "a few of my recent scans have been incorrectly registering English
  // cards on screen as Japanese card results"; the journal: Magmortar and Kyogre full arts, ME, read "jp" with no number, the
  // English twin has the same picture, so the picture could not tell): the small card asks "English?" with a one-tap switch.
  // A blank number is the tell: an English modern card's number is what a scan reads best. Vintage Japanese prints none.
  let READ_JP = null;     // RECOG {at, soft, off}: the last reading said Japanese (soft: its number and total exist only in English; off: Derek chose English)
  let READ_LANG = null;   // {at, ids}: the last reading was Japanese with no number; ids = the cards it offered
  let READ_PRINT = null;   // {id, k, done}: the printing the last reading named for its suggested card
  // Printing buttons in words Derek uses (2026-10-29: "hard to navigate between first edition, shadow, unlimited and
  // non-holo"): 1st Ed / Shadowless / Unlimited on vintage, Holo / Non-holo on modern, then Reverse and the Ball patterns,
  // always in that order. TCGplayer's "Normal" / "Holofoil" on a card that also has 1st Edition or Shadowless printings
  // is the Unlimited one. Two keys landing on one word keep their full names.
  function printLabels(keys) {
    const ed = keys.some((k) => /1st|shadowless/i.test(k)), out = {};
    for (const k of keys) {
      const s = k.toLowerCase(); let t, rank;
      if (/master ball/.test(s)) { t = "Master Ball"; rank = 6; }
      else if (/pok[eé] ball/.test(s)) { t = "Poké Ball"; rank = 5; }
      else if (/reverse/.test(s)) { t = "Reverse"; rank = 4; }
      else if (/1st/.test(s) && /shadowless/.test(s)) { t = "Shdl 1st"; rank = 0.5; }   // before "1st": Shadowless 1st Edition read "1st Ed" (2026-12-01)
      else if (/1st/.test(s)) { t = "1st Ed"; rank = 0; }
      else if (/shadowless/.test(s)) { t = "Shadowless"; rank = 1; }
      else if (/unlimited/.test(s) || (ed && /^(normal|holofoil)$/.test(s))) { t = "Unlimited"; rank = 2; }
      else if (/holo/.test(s)) { t = "Holo"; rank = 2; }
      else if (/normal/.test(s)) { t = "Non-holo"; rank = 3; }
      else { t = shortPrint(k); rank = 7; }
      out[k] = { t, rank };
    }
    const seen = {}; for (const k of keys) (seen[out[k].t] = seen[out[k].t] || []).push(k);
    for (const t in seen) if (seen[t].length > 1) for (const k of seen[t]) out[k].t = shortPrint(k);
    return out;
  }
  // a printing key in two parts: the edition (only when the card has 1st Edition / Shadowless printings) and the finish
  // The holo kind lives in the product name, not the printing (Derek, 2026-12-01: "if it's a specific type of holo, like Cosmos
  // or Cracked Ice, I want to see that"): 260 names say Cosmos Holo, 88 Cracked Ice, 180 Mirror Holo(foil), a few Water Web /
  // Sheen / Line / Tinsel / Sparkle, and ball / energy / Team Rocket patterns. The name's kind replaces a plain finish.
  const HOLO_KINDS = [[/\breverse cosmos\b/i, "REVERSE COSMOS", "rev"], [/\bcosmos\b/i, "COSMOS HOLO", "holo"], [/\bcracked ice\b/i, "CRACKED ICE", "holo"],
    [/\bmirror\b/i, "MIRROR HOLO", "rev"], [/\bwater web\b/i, "WATER WEB", "holo"], [/\bsheen holo\b/i, "SHEEN HOLO", "holo"], [/\bline holo\b/i, "LINE HOLO", "holo"],
    [/\btinsel holo\b/i, "TINSEL HOLO", "holo"], [/\bsparkle holo\b/i, "SPARKLE HOLO", "holo"], [/\blove ball pattern\b/i, "LOVE BALL", "ball"], [/\bfriend ball pattern\b/i, "FRIEND BALL", "ball"],
    [/\benergy symbol pattern\b/i, "ENERGY PATTERN", "ball"], [/\bteam rocket pattern\b/i, "ROCKET PATTERN", "ball"], [/\bnon[- ]holo\b/i, "NON-HOLO", "non"]];
  function printParts(k, keys, name) {
    const s = String(k).toLowerCase(), eds = keys.some((x) => /1st|shadowless/i.test(x));
    let ed = "", edC = "";
    if (/shadowless/.test(s)) { ed = "SHADOWLESS"; edC = "sh"; if (/1st/.test(s)) { ed = ["SHADOWLESS", "1ST ED"]; edC = ["sh", "ed"]; } }
    else if (/1st/.test(s)) { ed = "1ST ED"; edC = "ed"; }
    else if (/unlimited/.test(s) || eds) { ed = "UNLIMITED"; edC = "unl"; }
    let fi, fiC;
    if (/master ball/.test(s)) { fi = "MASTER BALL"; fiC = "ball"; }
    else if (/pok[eé] ball/.test(s)) { fi = "POKÉ BALL"; fiC = "ball"; }
    else if (/reverse/.test(s)) { fi = "REVERSE HOLO"; fiC = "rev"; }
    else if (/holo/.test(s)) { fi = "HOLO"; fiC = "holo"; }
    else if (/foil/.test(s)) { fi = "FOIL"; fiC = "holo"; }
    else { fi = "NON-HOLO"; fiC = "non"; }
    if (name && /^(HOLO|NON-HOLO|FOIL|REVERSE HOLO)$/.test(fi)) for (const [rx, t, c] of HOLO_KINDS) if (rx.test(name)) { if (fi !== "REVERSE HOLO" || c === "rev") { fi = t; fiC = c; } break; }
    return { ed, edC, fi, fiC };
  }
  P.printParts = printParts;   // tests
  // the printing in a word or two, for the shrunk card (no picture, no badge): "1st Holo", "Rev", "Shdl Non"
  function printShort(pp) {
    const ed = [].concat(pp.ed || []).map((t) => { const M = { "1ST ED": "1st", "SHADOWLESS": "Shdl", "UNLIMITED": "" }; return t in M ? M[t] : t; }).filter(Boolean);
    const fi = ({ "HOLO": "Holo", "REVERSE HOLO": "Rev", "NON-HOLO": "Non", "FOIL": "Foil", "POKÉ BALL": "Poké Ball", "MASTER BALL": "Master Ball" })[pp.fi] || pp.fi.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
    return ed.concat(fi).join(" ");
  }
  P.printShort = printShort;
  // the printing a result's one price belongs to (Derek, 2027-01-01: "I need to see Holo type from this screen as well"): the
  // printing the card opens on (openPrint), in a word or two, "Unl" kept when the card has editions, "+2" = other printings
  function pricePrint(r) {
    try {
      const keys = Object.keys((r && r.px) || {}); if (!keys.length || r.sealed) return "";
      const k = typeof openPrint === "function" ? openPrint(r) : keys[0], pp = printParts(k, keys, r.n);
      let t = printShort(pp); if ([].concat(pp.ed).includes("UNLIMITED")) t = "Unl " + t;
      return t + (keys.length > 1 ? " +" + (keys.length - 1) : "");
    } catch (_) { return ""; }
  }
  P.pricePrint = pricePrint;
  const shortPrint = (k) => { const s = typeof prettyPrinting === "function" ? prettyPrinting(k) : k;
    return s.replace(/^Reverse Holo$/i, "Reverse").replace(/^Normal$/i, "Non-holo").replace(/Unlimited/g, "Unl").replace(/Shadowless/g, "Shdl").replace(/\s*Pattern$/i, "").replace(/Pok[eé] Ball/i, "Poké Ball").replace(/(Ball) Holo$/, "$1"); };
  // wrap the matcher once (automatch.js loads before this file): remember the printing its finish read names
  if (typeof window.autoMatch === "function" && !window.autoMatch.__ph) {
    const am = window.autoMatch;
    window.autoMatch = function (read, ctx) { const m = am(read, ctx); try { READ_JP = read && read.language === "jp" && !(m && m.langUnsure) ? { at: Date.now(), soft: !!(m && m.swapped), ids: new Set([].concat((m && m.pool) || [], (m && m.list) || []).map((c) => (c && c.id) || c).concat(m && m.suggestion ? [m.suggestion] : []).filter(Boolean)) } : null; } catch (_) {} try { READ_LANG = read && read.language === "jp" && ((!read.number && !read.total) || (m && m.langUnsure)) ? { at: Date.now(), unsure: !!(m && m.langUnsure), ids: new Set(((m && m.pool) || []).map((c) => c.id)) } : null; } catch (_) {} try { if (m && m.suggestion && m.printing && (!READ_PRINT || READ_PRINT.id !== m.suggestion || READ_PRINT.k !== m.printing)) READ_PRINT = { id: m.suggestion, k: m.printing, done: false }; } catch (_) {} return m; };
    window.autoMatch.__ph = true;
  }
  // break-even: the most you can pay and not lose money (fees, shipping and your list markup, 0% margin): the app's own
  // bidForMargin at 0, what the desktop tiles call "b/e". Shown with cents.
  // with cents (Derek, 2026-10-29: "b/e needs to show cents"): it is a ceiling to judge against, not a bid to send
  // break-even = what a sale nets after fees (bidForProfit at $0), same as the open card's b/e. Not bidForMargin(mkt, 0):
  // that also keeps the min profit per card ($0.25), so the small card read $0.25 under the full view (2026-10-31)
  // Bid read on each tile (Derek, 2026-12-15: "always show percentage of market and expected net percentage"): the bid as %
  // of the tile's market ("72% of $2.79") and its net % after fees beside the condition ("NM +17%"), from the app's own
  // bidRead / npOf (index.html). bid: the whole dollars the tile sends.
  const readOf = (bid, mkt, ctx) => { try { const v = typeof bid === "number" ? bid : Math.floor(parseFloat(String(bid).replace(/[^0-9.]/g, "")) || 0); return v >= 1 && mkt > 0 && typeof bidRead === "function" ? bidRead(v, mkt, npOf(mkt, ctx)) : null; } catch (_) { return null; } };
  const nmTag = (o) => (o ? ` <span class="pnm" style="color:${nmCol(o)}">${nmTxt(o)}</span>` : "");
  const kM = (v, m$) => (v >= 1000 ? "$" + (v >= 10000 ? Math.round(v / 1000) : (Math.round(v / 100) / 10)) + "k" : m$(v));   // $100,000 -> $100k: the % must not be cut off
  // by: "sold" / "listed" when the price is not TCG's market but recent sales or what 3+ sellers list (Derek, 2027-01-01: "$24 but
  // then 71% of $19: shouldn't it be the same number?"); the word sits where "of" was, so the tile grows no wider
  const mktLine = (o, mkt, m$, by) => (o ? `<small class="${by ? "pby" : ""}" title="the bid is ${o.pm}% of ${by ? "the " + m$(mkt) + (by === "sold" ? " recent sales (TCG market is higher)" : " that 3+ sellers list") : "the " + m$(mkt) + " market"}"><span class="ppm">${o.pm}%</span><i class="pof">${by || "of"}</i>${kM(mkt, m$)}</small>` : `<small><i>${by || "mkt"}</i>${mkt > 0 ? m$(mkt) : "–"}</small>`);
  const beOf = (mkt, ctx) => { try { const v = mkt > 0 && typeof bidForProfit === "function" ? bidForProfit(mkt, 0, ctx) : 0; return v > 0 ? "$" + (v >= 100 ? Math.floor(v).toLocaleString("en-US") : v.toFixed(2)) : "–"; } catch (_) { return "–"; } };
  // Every card shown gets the TCGplayer fast read in the background (Derek, 2026-10-23): LP / MP / HP / DMG then come
  // from TCGplayer's own market, listings and sales instead of the usual shares of NM. Same request a condition link
  // sends (extension/tcgfast.js through the app); the app applies every condition and the grid, which the small card
  // mirrors, re-renders. Once per printing per 10 minutes; a failure is only marked, never opens the browser.
  const FAST_AUTO = {}; let fastT = 0, fastKey = "";
  function autoFast(card) {
    const a = card && card.querySelector('.condgrid a.clink[href*="tcgplayer.com/product/"]'); if (!a) return;
    let u; try { u = new URL(a.href); } catch (_) { return; }
    const pid = (/\/product\/(\d+)/.exec(u.pathname) || [])[1], printing = u.searchParams.get("Printing") || "";
    if (!pid) return;
    const k = pid + "|" + printing;
    if (k === fastKey || (FAST_AUTO[k] && Date.now() - FAST_AUTO[k] < 10 * 60e3)) { if (FAST_OK[pid]) checkOff("tcg"); return; }
    fastKey = k; clearTimeout(fastT);
    if (SCAN.post) checkOn("tcg", 8000);
    fastT = setTimeout(() => {   // settle: stepping through candidates does not fire a read per step
      if (fastKey !== k) return;
      FAST_AUTO[k] = Date.now();
      const q = { req: Date.now(), pid, printing, cond: "NM" };
      try { FAST_REQ = q; } catch (_) {}   // the app's own request slot: its ack handler applies the reply
      handle(Object.assign({ type: "cardcomp-tcg-fast", auto: true }, q));
    }, 600);
  }
  const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 60 ? "now" : s < 3600 ? Math.round(s / 60) + "m" : Math.round(s / 3600) + "h"; };
  // the condition the live Whatnot lot says ("Lightly Played • Card"), while it runs
  const lotCond = () => (lot && !lot.ended && lot.cond && SHOW.includes(lot.cond) ? lot.cond : "");

  // ---- language: one button, EN -> JP -> 中 -> EN (Derek, 2026-11-30: "one tap brings it to Japanese, another to Chinese,
  // another back to English"), starting on the language the card was read in. JP is the same card in the Japanese set the
  // English one maps to, same rarity tier (index.html zhCandsOne, the twin the Chinese price already uses); 中 is the Chinese
  // copy price of the card. A stop the card does not have is skipped (no Japanese twin: EN -> 中 -> EN).
  const TWINS = new Map();   // card id -> {en, jp} (zhCandsOne walks the catalog: once per card)
  function twins(r) {
    if (!r) return { en: null, jp: null };
    if (TWINS.has(r.id)) return TWINS.get(r.id);
    let o = { en: null, jp: null };
    if ((r.game || "pkmn") === "pkmn" && !r.sealed) {
      o[(r.lang || "en") === "jp" ? "jp" : "en"] = r;
      try { if (typeof zhCandsOne === "function") for (const c of zhCandsOne(r)) { const k = (c.lang || "en") === "jp" ? "jp" : "en"; if (!o[k]) o[k] = c; } } catch (_) {}
    }
    if (TWINS.size > 500) TWINS.clear();
    TWINS.set(r.id, o); return o;
  }
  const LANG_ORDER = ["en", "jp", "zh", "ko"], LANG_TXT = { en: "EN", jp: "JP", zh: "中", ko: "한" };   // ko: Korean copies (Derek, 2026-12-01), priced like the Chinese ones
  function langStops(r) { const t = twins(r); return LANG_ORDER.filter((k) => (k === "zh" || k === "ko" ? !!(t.en || t.jp) && typeof zhLookup === "function" : !!t[k])); }
  function langBtn(r, cur) {
    const stops = langStops(r); if (!stops.length) return "";
    cur = cur || ((r.lang || "en") === "jp" ? "jp" : "en");
    const next = stops[(stops.indexOf(cur) + 1) % stops.length];
    const dots = stops.map((k) => (k === cur ? "●" : "○")).join("");
    return `<span class="lg ${cur}${stops.length < 2 ? " one" : ""}" data-t="lang" data-to="${next}" data-id="${esc(r.id)}" title="${stops.length < 2 ? "no other language for this card" : "tap for " + LANG_TXT[next]}"><b>${LANG_TXT[cur]}</b><i>${dots}</i></span>`;
  }
  let FORCE_ID = null, OWN_RENDER = false;   // the card the language button switched to (results redrawn by us, not a new search)
  function showCard(c) {   // that card first, the other results after it, in their order (‹ › still step through them)
    if (!c || typeof render !== "function") return;
    const ids = cands().map((x) => x.dataset.id).filter((id) => id !== c.id);
    const list = [c, ...ids.map((id) => zhById(id)).filter(Boolean)].slice(0, 16).map((x, k) => Object.assign({}, x, { score: 1000 - k }));
    OWN_RENDER = true; FORCE_ID = c.id; CUR = -1; PICKED = true;
    render(list, false, false);
  }
  // a scan started over a card Derek chose (see OWN / KEEP at the top)
  function keepAtScan() {
    KEEP = ALT = null;
    const fc = focusCard(); if (!fc || MODE !== "card" || FIND || window.ZH_LAST) return;
    if (!(OWN.at > FILL_AT)) return;   // the last scan's answer, untouched since: the new scan replaces it
    // the card on screen is the last scan's own answer (Derek bid on it, scrolled it, opened the pictures): nothing was
    // chosen over the scan, so the new scan replaces it. Only a card he searched for or picked instead is kept (2026-12-15:
    // 6 of 44 scans left the previous card up, 4 of them with a sure picture of the new one)
    if (ANS && ANS === fc.dataset.id) return;
    const lk = lot && !lot.ended ? lot.startedAt : null, now = Date.now();
    const ok = lk != null ? (OWN.lot === lk || (OWN.lot == null && OWN.at > LOT_END_AT && now - OWN.at < 90e3)) : (OWN.at > LOT_END_AT && now - OWN.at < 20e3);
    if (ok && zhById(fc.dataset.id)) { KEEP = { id: fc.dataset.id, gen: GEN }; PICKED = true; FORCE_ID = KEEP.id; }
    paintAlerts();
  }
  // the scan's answer landed: note it, then put the kept card back in front (its answer stays in the list after it)
  function keepAgain() {
    const a = $("#results .card.autosug") || cands()[0];
    if (a) ALT = { id: a.dataset.id, sure: sureCard(a), sug: a.classList.contains("autosug") };
    const k = zhById(KEEP.id); if (!k) { KEEP = null; PICKED = false; FORCE_ID = null; return; }
    showCard(k); paintAlerts();
  }
  // A Japanese card under English prices (Derek, 2026-12-28, a Japanese Mewtwo VSTAR bid off English prices: "at the very least
  // make it super loud if the language is jp"): the last reading said Japanese and the card on screen is not Japanese. Red on
  // the picture, the name, the language button and the card's edge; nothing swaps, no height added. Ends when Derek chooses
  // English (the language button, the EN question), types a search, or the next reading.
  function jpMis(r) {
    if (!READ_JP || READ_JP.off || READ_JP.soft || Date.now() - READ_JP.at > 15 * 60e3) return false;
    if (READ_JP.ids && READ_JP.ids.size && !(r && READ_JP.ids.has(r.id))) return false;   // only on a card that reading offered: not on one Derek searched or kept
    return !!r && !r.sealed && (r.game || "pkmn") === "pkmn" && (r.lang || "en") !== "jp";
  }
  P.readLangOff = () => { const k = READ_LANG ? [...READ_LANG.ids] : null; READ_LANG = null; return k; };   // tests
  P.readLangOn = (ids, unsure) => { READ_LANG = ids ? { at: Date.now(), unsure: !!unsure, ids: new Set(ids) } : null; };   // tests
  P.jpRead = (ids) => { READ_JP = { at: Date.now(), soft: false, ids: new Set(ids || []) }; };   // tests: a Japanese reading that offered these cards
  P.jpMis = () => { const fc = focusCard(), r = fc && zhById(fc.dataset.id); return jpMis(r); };   // tests
  function langLine() {
    const fc = focusCard(), id = fc && fc.dataset.id;
    if (!READ_LANG || !id || !READ_LANG.ids.has(id) || Date.now() - READ_LANG.at > 15 * 60e3) return "";
    const r = zhById(id); if (!r || (r.lang || "en") !== "jp") return "";
    const en = twins(r).en; if (!en) return "";
    return `<div class="palt"><span>JP read, no number. English? ${esc(en.s || "")}${en.num ? " #" + esc(en.num) : ""}</span><button data-t="toen">EN</button></div>`;
  }
  P.langLine = langLine;   // tests
  P.paintNow = () => paintBar(); P.langTo = (id, to) => langTo(id, to);   // tests
  function altLine() {
    if (!keepOn() || !ALT) return keepOn() ? '<div class="palt">scanning: your card stays</div>' : "";
    if (ALT.id === KEEP.id) return '<div class="palt ok">scan agrees ✓</div>';
    const c = zhById(ALT.id); if (!c) return "";
    return `<div class="palt${ALT.sure ? " sure" : ""}"><span>scan${ALT.sure ? " (sure)" : ALT.sug ? "" : " (unsure)"}: ${esc(c.n)} · ${esc(c.s || "")}${c.num ? " #" + esc(c.num) : ""}</span><button data-t="alt">use it</button></div>`;
  }
  function langTo(id, to) {
    const r = zhById(id); if (!r) return;
    const t = twins(r);
    touched();
    if (to === "zh" || to === "ko") {
      const lead = r;   // the card on screen (a Japanese card's Chinese copy follows the Japanese numbering); its twin is asked too
      ZH_KEY = "lang:" + to + ":" + lead.id; ZH_PICK = lead.id; ZH_FROM = "lang";
      window.ZH_LAST = { at: Date.now(), key: ZH_KEY, ids: [lead.id], lang: true, fl: to };
      zhStart(lead.id, to); paintBar(); return;
    }
    if (to === "en" && READ_JP) READ_JP.off = true;   // Derek chose English: the Japanese warning ends
    const c = t[to]; if (!c) return;
    if (zhActive()) { window.ZH_LAST = null; ZH_PICK = null; }
    const fc = focusCard();
    if (fc && fc.dataset.id === c.id) { paintBar(); return; }
    showCard(c);
  }
  // GOALS: two hairlines on the card's top edge, no height (Derek, 2026-12-16): profit made this month toward the goal (green),
  // budget spent (gold, red when over or the room before the Amex close is low). The app works them out (goalNow).
  let GOAL_SIG = "";
  // whole days from today to the close day ("3d"), "today" on the close day itself
  function goalDaysLeft(close, now) {
    const n = now || new Date(), t0 = new Date(n.getFullYear(), n.getMonth(), n.getDate()), c0 = new Date(close.getFullYear(), close.getMonth(), close.getDate());
    const d = Math.round((c0 - t0) / 864e5);
    return d > 0 ? d + "d" : "today";
  }
  window.__phone_goalDaysLeft = goalDaysLeft;
  function winMoney(v) { const a = Math.abs(+v || 0); return "$" + (a < 10 && Math.abs(a - Math.round(a)) >= 0.005 ? a.toFixed(2) : Math.round(a)); }
  P.winMoney = winMoney;   // tests
  function paintGoalLines() {
    const el = $("#phonegoal"); if (!el) return;
    let G = null; try { G = window.goalNow && window.goalNow(); } catch (_) {}
    const K = (v) => { try { return goalK(v); } catch (_) { return "$" + Math.round(v); } };
    const pc = (f) => Math.max(0, Math.min(100, f * 100)).toFixed(0) + "%";
    let html = "";
    // this stream's blended buy % (paid / market over your priced wins here): green at 65% or under (ideal), gold to 75%
    // (walk-away), red over; "· 9" = wins it counts. Only while a seller is on screen and you have a priced win there.
    let SB = null; try { SB = window.streamBuyNow && window.streamBuyNow(); } catch (_) {}
    let WK = null; try { WK = window.weakNow && window.weakNow(); } catch (_) {}   // weak room (scoutWeak in index.html): this stream is not paying
    try { paintIdle(G, SB, WK); } catch (_) {}
    if (G && (G.n || G.budget != null)) {
      const mn = new Date(G.mon + "-01T12:00").toLocaleString("en-US", { month: "short" }), tick = `<u style="left:${pc(G.pace)}"></u>`;
      const pf = G.goal > 0 ? G.profit / G.goal : 0;
      // with the stream part beside them the labels go short, so the numbers are never cut ("profit $3.2k/4.0k", "room $1.2k")
      html = SB ? `<span class="g gp"><em class="gl">profit </em><b>${K(G.profit)}</b><small class="gd">/${K(G.goal).replace("$", "")}</small><i style="width:${pc(pf)}"></i>${tick}</span>`
        : `<span class="g gp"><em class="gw">${mn} </em><em class="gl">profit </em><b>${K(G.profit)}</b><small class="gd go"><em class="gw"> of $</em>${K(G.goal).replace("$", "")}</small><i style="width:${pc(pf)}"></i>${tick}</span>`;
      if (G.budget != null) {
        const warn = !!G.low, bf = G.budget > 0 ? G.spent / G.budget : 0;
        // this Amex statement: spent since the cash read of the target (plan + safe extra) to the close, tick = days gone
        // (Derek, 2026-12-18: "render target and progress"), e.g. "to 12/20 $640/4.7k"
        if (G.room != null && G.roomCap > 0 && G.close && G.cycSpent != null) {
          // days left to the Amex close, not its date (Derek, 2026-12-18: "to 12/20 takes up so much space ... just 7d")
          const cd = goalDaysLeft(G.close), cf = G.cycSpent / G.roomCap;
          // the month's live total first (Derek, 2026-12-18: "total spend this month, live, vs goal"), the first thing to drop when tight
          html += `<span class="g gb${warn ? " w" : ""}">${G.stale ? `<em class="gm" style="color:#e8a33d">cash tab ${G.asOf.getMonth() + 1}/${G.asOf.getDate()} · </em>` : K(G.spent) === K(G.cycSpent) ? "" : `<em class="gm">${mn} ${K(G.spent)} · </em>`}<em class="gl"${G.stale ? ' style="color:#e8a33d"' : ""}>${G.stale ? "⚠" : ""}${cd} </em><b>${K(G.cycSpent)}</b><small class="gd">/${K(G.roomCap).replace("$", "")}</small><i style="width:${pc(cf)}"></i><u style="left:${pc(G.cycPace)}"></u></span>`;
        } else {
          const what = G.room != null ? (G.room < 0 ? `${SB ? "" : "budget "}<b>over ${K(-G.room)}</b>` : `${SB ? '<em class="gw">room </em>' : "budget room "}<b>${K(G.room)}</b>`) : SB ? `budget <b>${K(G.spent)}</b>/${K(G.budget).replace("$", "")}` : `budget <b>${K(G.spent)}</b> of ${K(G.budget)}`;
          html += `<span class="g gb${warn || bf > 1 ? " w" : ""}">${what}<i style="width:${pc(bf)}"></i>${tick}</span>`;
        }
      } else html += `<span class="g gb">spent <b>${K(G.spent)}</b><em class="gl"> · no target</em></span>`;
    }
    if (WK) html += `<span class="g gs hi" title="${WK.why}"><b>⚠ weak${SB ? "" : " room"}</b>${SB ? ` · <em class="gw">buy </em>${Math.round(SB.pct * 100)}%` : ""}</span>`;
    else if (SB) html += `<span class="g gs ${SB.pct <= 0.65 ? "lo" : SB.pct <= 0.75 ? "mid" : "hi"}">buy <b>${Math.round(SB.pct * 100)}%</b> · ${SB.n}<em class="gw"> won</em></span>`;
    if (html === GOAL_SIG) return; GOAL_SIG = html;
    el.innerHTML = html; el.style.display = html ? "" : "none";
    goalFit();
  }
  // fonts differ by phone: when a part is still cut, drop the label words and keep the numbers ("$3.2k  $1.2k  buy 66% · 9")
  function goalFit() {
    const el = $("#phonegoal"); if (!el || !el.firstChild) return;
    // the label words go first, then the "/4.7k" targets, so the target stays whenever it fits
    // measured on the text itself: scrollWidth rounds to whole px and missed a part cut by under a pixel (an ellipsis at 205 px)
    const over = (g) => { const r = document.createRange(); r.selectNodeContents(g); return r.getBoundingClientRect().right > g.getBoundingClientRect().right + 0.25; };
    const cut = () => [...el.querySelectorAll(".g")].some(over);
    // drop order: small words ("Dec", "won"), then the labels ("profit", "3d", "no target"), last the "/3.0k" targets
    // order: small words, the month's total ("Dec $15k · ", never shown without its "3d" label beside it), labels, "/3.0k"
    el.classList.remove("t1", "t2", "t3", "tight");
    for (const c of ["t1", "t2", "t3", "tight"]) { if (!cut()) break; el.classList.remove("t1", "t2", "t3"); el.classList.add(c); }
  }
  // a win: READ celebrates it (app 10+), bigger for bigger wins, then the month's profit and budget room
  window.addEventListener("cardcomp-won", (e) => {
    const d = e.detail || {}, G = d.G, K = (v) => { try { return goalK(v); } catch (_) { return "$" + Math.round(v); } };
    // cents under $10 (Derek, 2026-12-18: "when I win cents, it shows +$0"); a whole price stays "$4"
    const m = winMoney, pm = d.pct != null ? Math.round(d.pct * 100) + "% MKT" : "";
    const sh = d.ship >= 0.01 && d.tier !== "plain" ? " · " + m(d.ship) + " SHIP" : "";   // the stream's shipping on this win, the usual reason a win nets less than b/e - price
    const t1 = d.tier === "big" ? "BIG WIN +" + m(d.net) : d.tier === "plain" || d.tier === "loss" ? "WON " + m(d.cost) : "WON +" + m(d.net);
    const s1 = (d.tier === "plain" ? "NO CARD" : d.tier === "loss" ? "−" + m(d.net) + " AT MKT" : pm) + sh;
    let t2 = "", s2 = "", warn = false;
    if (G) {
      t2 = "PROFIT " + K(G.profit) + " / " + K(G.goal);
      if (G.room != null) { warn = !!G.low; s2 = G.roomCap > 0 && G.close && G.cycSpent != null ? "SPENT " + K(G.cycSpent) + " / " + K(G.roomCap) + ", " + goalDaysLeft(G.close).toUpperCase() + " LEFT" : G.room < 0 ? "BUDGET OVER " + K(-G.room) : "BUDGET ROOM " + K(G.room); }
      else if (G.budget != null) s2 = "SPENT " + K(G.spent) + " / " + K(G.budget);
    }
    // the stream's new blended buy % takes the second phase (the month stays on the goal line); a budget warning keeps its place
    const SB = d.SB;
    if (SB && !warn) { t2 = "STREAM " + Math.round(SB.pct * 100) + "% MKT"; s2 = SB.n + (SB.n === 1 ? " WIN" : " WINS") + (SB.net != null ? " · " + (SB.net >= 0 ? "+" : "−") + Math.round(Math.abs(SB.net) * 100) + "% NET" : ""); }
    WON_LAST = { tier: d.tier, t1, s1, t2, s2, warn };
    GOAL_SIG = null; try { paintGoalLines(); } catch (_) {}
    const g = $("#phonegoal"); if (g) { g.classList.add("won"); setTimeout(() => g.classList.remove("won"), 4000); }
    try { if (napi() >= 10) A.win(JSON.stringify(WON_LAST)); else A.toast(t1 + (s1 ? " · " + s1 : "")); } catch (_) {}
  });
  let WON_LAST = null; P.wonLast = () => WON_LAST;   // tests
  // READ at rest shows how you are doing (Derek, 2026-12-18: "it can just be the known place for clicking on for scanning, but
  // otherwise, by default, it's giving me key information about my performance"): this stream's net and buy % once you have
  // a priced win here, else the month's profit; nothing to show = "READ". Gold as before, so it still reads as the button.
  // Needs app API 11 (ReadButton.setIdle); older apps keep "READ".
  let IDLE_SIG = null, IDLE_LAST = { t: "", s: "" }; P.idleLast = () => IDLE_LAST;   // tests
  function idleInfo(G, SB, WK) {
    const K = (v) => { try { return goalK(v); } catch (_) { return "$" + Math.round(v); } };
    // a weak room says so in place of the stream's buy % (the net stays): time to look for another room
    if (WK) return { t: SB && SB.netD != null ? (SB.netD < 0 ? "−" : "+") + winMoney(SB.netD) : "WEAK ROOM", s: SB && SB.netD != null ? "⚠ WEAK ROOM · " + (WK.hour ? "LAST HOUR" : WK.min + " MIN") : (WK.hour ? "LAST HOUR" : WK.min + " MIN") + " · NO PRICED WINS" };
    if (SB && SB.netD != null) return { t: (SB.netD < 0 ? "−" : "+") + winMoney(SB.netD), s: "STREAM " + Math.round(SB.pct * 100) + "% · " + SB.n + " WON" };
    // no stream yet: spend vs the Amex-cycle target (Derek, 2026-12-20: "let's not do profit here, change to actual vs goal spend")
    if (G && G.roomCap > 0 && G.close && G.cycSpent != null) {
      const d = goalDaysLeft(G.close).toUpperCase();
      return { t: K(G.cycSpent), s: "OF " + K(G.roomCap).toUpperCase() + " · " + (d === "TODAY" ? "CLOSES TODAY" : d + " LEFT") };
    }
    if (G && G.spent != null && G.spent > 0) {
      const mn = new Date(G.mon + "-01T12:00").toLocaleString("en-US", { month: "short" }).toUpperCase();
      return { t: K(G.spent), s: mn + " SPENT" };
    }
    return { t: "", s: "" };
  }
  function paintIdle(G, SB, WK) {
    const x = idleInfo(G, SB, WK); IDLE_LAST = x;
    const sig = x.t + "|" + x.s; if (sig === IDLE_SIG) return; IDLE_SIG = sig;
    try { if (napi() >= 11) A.idle(JSON.stringify(x)); } catch (_) {}
  }
  P.goalPaint = () => { GOAL_SIG = null; paintGoalLines(); };   // tests
  P.alerts = () => paintAlerts();   // tests
  setInterval(() => { try { paintGoalLines(); } catch (_) {} }, 30e3);
  function paintBar() {
    try { paintGoalLines(); } catch (_) {}
    const w = wrap(); if (!w) return;
    { const pc = w.querySelector("#phonecard") || (w.id === "phonecard" ? w : null); if (pc) pc.classList.toggle("pre", preOK()); }
    const el = w.querySelector("#phonebar");
    const jpEdge = (on) => { const pc = w.querySelector("#phonecard") || (w.id === "phonecard" ? w : null); if (pc) pc.classList.toggle("jpmis", !!on); };
    const tools = (FIND ? `<span class="st" data-t="full" title="the full view" style="font-size:12px;font-weight:700">full</span>` : `<span class="st" data-t="search" title="search">&#128269;</span>`) + (MODE !== "card" ? `<span class="st on" data-t="toggle" title="back to the small card">&#9652;</span>` : "");
    if (MODE === "card" && zhActive()) { jpEdge(false); paintZh(el, tools); paintMore(null); paintStat(); sizeSoon(); return; }
    if (needPick() && cands().length) { jpEdge(false); paintPicker(el, tools); paintMore(null); paintStat(); sizeSoon(); return; }
    const card = focusCard(), id = card && card.dataset.id, r = id && typeof CARDS !== "undefined" ? CARDS.find((x) => x.id === id) : null;
    if (!r) {
      const html = `<div class="pe"><div><b>No card yet</b><span>Tap <b>READ</b> when a card is on screen, or search.</span></div><div class="ptools">${tools}</div></div>`;
      if (el.innerHTML !== html) { el.innerHTML = html; wire(el, null); }
      jpEdge(false); paintMore(null); paintStat(); sizeSoon(); return;
    }
    const jm = jpMis(r);
    // RECOG a Japanese card on the small card always says so on its picture (Derek, 2027-01-02, an English M Venusaur-EX bid
    // off the Japanese card's $463: "it wasn't obvious it was a Japanese result"). jq: the reading that offered it saw no
    // number, so the language itself is in doubt: red and pulsing, like the English-prices warning.
    const jc = !jm && !!r && !r.sealed && (r.game || "pkmn") === "pkmn" && (r.lang || "en") === "jp";
    const jq = jc && !!READ_LANG && READ_LANG.ids.has(r.id) && Date.now() - READ_LANG.at < 15 * 60e3;
    // the English card of a list that mixes both languages (M / Mega read as Japanese, no number) asks the same question
    const eq = !jm && !jc && !!r && !r.sealed && (r.game || "pkmn") === "pkmn" && !!READ_LANG && READ_LANG.unsure && READ_LANG.ids.has(r.id) && Date.now() - READ_LANG.at < 15 * 60e3;
    jpEdge(jm || jq || eq);
    if (MODE === "card" && !(FIND && qFocused())) ensureOpen(card);   // only in the compact view: opening a card blurs the search box (not while typing in it)
    const list = cands(), i = list.indexOf(card), n = list.length;
    const grid = card.querySelector(".condgrid");
    const btns = grid ? Array.from(grid.querySelectorAll(".bd.cpy[data-cond]")) : [];
    if (grid) autoFast(card);
    const pks = Array.from(card.querySelectorAll(".pchips .pchip"));
    // the read saw the finish (holo, reverse, Poké Ball...): start on that printing, once per reading, never over Derek's own tap
    if (READ_PRINT && READ_PRINT.id === r.id && !READ_PRINT.done && pks.length > 1) {
      READ_PRINT.done = true;
      const want = pks.find((c) => c.dataset.k === READ_PRINT.k);
      if (want && !want.classList.contains("on") && USER_PRINT[r.id] == null) want.click();
    }
    // the grid must be the chip's printing (Derek, 2026-12-18, Vileplume δ Holon Phantoms: the Holo chip was on, the tiles
    // showed Reverse Holo's $87.08 and its "NM listed $698"): when the grid's TCGplayer link names another printing, redraw
    // it from the chip (once a second at most) and show no bids until it agrees. A blank beats a wrong price.
    { const on0 = card.querySelector(".pchips .pchip.on"), gl = grid && grid.querySelector('a.clink[href*="tcgplayer.com/product/"]');
      let gp = null; try { gp = gl ? new URL(gl.href).searchParams.get("Printing") || "" : null; } catch (_) {}
      const want = on0 && typeof tcgPrint === "function" ? tcgPrint(on0.dataset.k) : null;
      if (gp && want != null && gp !== want && card.querySelectorAll(".pchips .pchip").length > 1) {
        P.gridFix = (P.gridFix || 0) + 1;
        if (Date.now() - (GRID_FIX_AT[r.id] || 0) > 1000) { GRID_FIX_AT[r.id] = Date.now(); try { A.log("grid " + gp + " vs chip " + want + " on " + r.id + ": redrawn"); } catch (_) {} on0.click(); }
        setTimeout(paintBar, 150); return;
      } }
    const pk = card.querySelector(".pchips .pchip.on"), printing = pk ? (typeof prettyPrinting === "function" ? prettyPrinting(pk.dataset.k) : pk.dataset.k) : "";
    const readK = READ_PRINT && READ_PRINT.id === r.id ? READ_PRINT.k : "";
    const labs = printLabels(pks.map((c) => c.dataset.k));
    const pchips = pks.length > 1 ? `<div class="pp${pks.length >= 4 ? " n4" : ""}" style="grid-template-columns:repeat(${Math.min(pks.length, 4)},minmax(0,1fr))">` + pks.map((c) => { const mm = /\$([\d,]+(?:\.\d+)?)/.exec(c.textContent || ""), v = mm ? +mm[1].replace(/,/g, "") : 0; return { c, v, l: labs[c.dataset.k] }; })
      .sort((a, b) => a.l.rank - b.l.rank || b.v - a.v).map(({ c, v, l }) =>
      `<span class="pq${c.classList.contains("on") ? " on" : ""}${c.dataset.k === readK ? " rd" : ""}" data-t="print" data-k="${esc(c.dataset.k)}" title="${esc(typeof prettyPrinting === "function" ? prettyPrinting(c.dataset.k) : c.dataset.k)}${c.dataset.k === readK ? " (the printing the read saw)" : ""}"><b>${esc(pks.length >= 4 && l.t === "Master Ball" ? "Master" : l.t)}</b><i>${v > 0 ? money(v).replace(/\.\d\d$/, (x) => (v >= 10 ? "" : x)) : "–"}</i></span>`).join("") + `</div>` : "";
    let rows;
    if (r.sealed) {   // sealed (2026-12-07): one tile, the margin bid of the open product's bid table; no conditions
      const mb = card.querySelector(".maxbid .bidtbl .cpy[data-bid]"), pk1 = card.querySelector(".pchips .pchip.on");
      const m = (pk1 && r.px && r.px[pk1.dataset.k] && (r.px[pk1.dataset.k].m != null ? r.px[pk1.dataset.k].m : r.px[pk1.dataset.k].l)) || (typeof openMarket === "function" ? openMarket(r) : typeof bestMarket === "function" ? bestMarket(r) : 0);
      rows = [{ c: "SEALED", mkt: m, bid: mb ? "$" + Math.floor(+mb.dataset.bid || 0).toLocaleString("en-US") : "…", b: mb }];
    } else if (btns.length) {
      const whole = (t) => { const v = Math.floor(parseFloat(String(t).replace(/[^0-9.]/g, "")) || 0); return v >= 1 ? "$" + v.toLocaleString("en-US") : "<$1"; };   // what copyAmt copies
      rows = SHOW.map((c) => { const b = btns.find((x) => x.dataset.cond === c); return b ? { c, mkt: +b.dataset.mkt || 0, by: b.dataset.by || "", bid: whole(b.dataset.bid || b.textContent), b } : null; }).filter(Boolean);
    } else {   // grid still loading: NM from the tile, the others from the usual condition shares
      const m = typeof openMarket === "function" ? openMarket(r) : typeof bestMarket === "function" ? bestMarket(r) : 0, chip = card.querySelector(".bids .bm b.rounded");
      rows = SHOW.map((c) => ({ c, mkt: m * (typeof condMult === "function" ? condMult(c, r.y, m) : 1), bid: c === "NM" && chip ? chip.textContent.trim() : "…", b: null }));
    }
    const tag = card.classList.contains("autosug") ? (card.classList.contains("byboth") ? "auto + picture" : card.classList.contains("bypic") ? "picture" : "best guess") : "";
    const img = typeof imgOf === "function" ? imgOf(r) : "";
    const col = (c) => (typeof COND_COLORS !== "undefined" && COND_COLORS[c]) || "var(--ink)";
    const flash = (c) => FLASH && FLASH.until > Date.now() && FLASH.cond === c ? FLASH.txt : null;
    const miss = notExact(r);
    const fk = card.querySelector('.condgrid a.clink[href*="tcgplayer.com/product/"]'), fpid = fk ? (/\/product\/(\d+)/.exec(fk.href) || [])[1] : "";
    // how fresh the condition prices are: the TCGplayer read of this printing and its age (Derek: "make sure the prices have
    // been recently updated"); pulsing while it runs, struck through when it failed (usual condition shares then)
    const fo = fpid && FAST_OK[fpid], fresh = fo ? (fo.ok ? `<i class="ok" title="every condition read from TCGplayer">✓ TCG ${ago(fo.at)}</i>` : '<i class="no" title="TCGplayer read failed: usual condition shares">TCG</i>') : fpid && FAST_AUTO[Object.keys(FAST_AUTO).find((k) => k.startsWith(fpid + "|")) || ""] ? '<i class="wt" title="reading every condition on TCGplayer">TCG…</i>' : "";
    // sales a month of this printing (Derek, 2026-12-11: volume as one number, low volume in red); from the same read
    const vol = fk && typeof volTag === "function" ? volTag(fk.href, lotCond() || "NM") : "";   // that condition's (the lot's, else NM): Derek, 2026-12-15 "volume by condition"
    const lotC = lotCond();
    let nws = ""; try { const nx = rows.find((x) => x.c === (lotC || "NM")) || rows[0], ny = nx ? newShare(saleCtx(r, nx.c), nx.mkt) : 1; nws = ny < 1 ? `<span class="nws" title="${esc(newSetNote(saleCtx(r, nx.c), nx.mkt))}">NEW ${Math.round(ny * 100)}%</span>` : ""; } catch (_) {}   // new set: the bids count on this share of market (Derek, 2026-12-25)
    let comp = ""; try { comp = fk && typeof compLine === "function" && !r.sealed ? compLine(fk.href, lotC || "NM") : ""; } catch (_) {}   // thin card: cheapest listed + last 3 sold
    // The printing the bids are for, on the picture, both parts at once (Derek, 2026-12-01: "non-holo vs holo and unlimited vs
    // 1st edition vs reverse are not all shown at once, so I'm not sure I have the right card selected"): the edition line when
    // the card has editions (1ST ED orange, SHADOWLESS purple, UNLIMITED grey), then the finish (HOLO gold, REVERSE blue,
    // NON-HOLO light, POKÉ / MASTER BALL green, FOIL gold for other games). ✓ = the scan saw this printing, a red edge = it saw
    // another one (that chip is dashed gold). Not on sealed.
    const selK = pk ? pk.dataset.k : Object.keys(r.px || {})[0] || "";
    const pp0 = selK && !r.sealed ? printParts(selK, pks.length ? pks.map((c) => c.dataset.k) : Object.keys(r.px || {}), r.n) : null;
    const badge = pp0 ? `<span class="pbadges${readK && readK !== selK ? " off" : ""}" title="${esc(printing || selK)}${readK ? (readK === selK ? ": the printing the scan saw" : ": the scan saw " + esc(typeof prettyPrinting === "function" ? prettyPrinting(readK) : readK)) : ""}">` +
      (readK && readK !== selK ? (() => { const q = printParts(readK, Object.keys(r.px || {})); return `<span class="pbadge miss">scan saw ${esc([].concat(q.ed || []).concat(q.fi === "REVERSE HOLO" ? "REVERSE" : q.fi).join(" ").toLowerCase())}</span>`; })() : "") +
      [].concat(pp0.ed || []).map((t, k) => `<span class="pbadge ${[].concat(pp0.edC)[k]}">${esc(t)}</span>`).join("") + `<span class="pbadge ${pp0.fiC}${pp0.fi.length > 11 ? " long" : ""}">${esc(pp0.fi)}${readK === selK ? " ✓" : ""}</span></span>` : "";
    // copies Derek already has listed on TCGplayer (index.html invListed, from the price check): "📦 2", the full line in the full view
    let invQ = 0; try { invQ = typeof invListed === "function" && !r.sealed ? invListed(r).reduce((t, x) => t + x.q, 0) : 0; } catch (_) {}
    const state = [n > 1 && i >= 0 ? `${i + 1}/${n}` : "", invQ ? `<i title="${invQ} listed on TCGplayer">📦 ${invQ}</i>` : "", tag ? esc({ "best guess": "guess", "picture": "pic", "auto + picture": "pic ✓" }[tag] || tag) : "", fresh, vol].filter(Boolean).join(" · ");
    // near mint copies of this printing he has sold before (index.html soldTag): a green strip on the picture, so nothing gets taller
    const sT = typeof soldTag === "function" ? soldTag(r, selK, true, lotC || "NM") : "", soldS = sT ? sT.replace('class="sbt"', `class="sbt sbs${nws ? " two" : ""}"`) : "";
    // shrunk (s4+, no picture): the printing as a word before the name; s6: the one tile left is the lot's condition, else the first
    const pps = pp0 ? `<i class="pps ${pp0.fiC}">${esc(printShort(pp0))}</i>` : "";
    const pri = rows.some((x) => x.c === lotC) ? lotC : rows.length ? rows[0].c : "";
    const html =
      `<div class="pc">` +
        `<div class="pimg" title="double-tap to see it large">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ""}${jm ? '<span class="ptop"><span class="pjp" data-t="jpoff" title="the scan read a Japanese card: these are English prices. Tap if the card is English">JAPANESE CARD<i>EN prices \u2715</i></span>' + nws + "</span>" : eq ? '<span class="ptop"><span class="pjp jc jq" title="the scan could not tell English from Japanese: check the card">ENGLISH?<i>check card</i></span>' + nws + "</span>" : jc ? `<span class="ptop"><span class="pjp jc${jq ? " jq" : ""}" title="${jq ? "read as Japanese with no number seen: check the card is not English" : "a Japanese card: these are Japanese prices"}">${jq ? "JAPANESE?" : "JAPANESE"}<i>${jq ? "check card" : "JP prices"}</i></span>` + nws + "</span>" : nws + soldS}${badge}${wrongShown() ? `<span class="pwr${WRONG.on ? " on" : ""}${jm || jc || eq ? " lo" : ""}" data-t="wrong" title="${WRONG.on ? "marked: this scan showed the wrong cards" + (WRONG.sent ? "" : " (tap to take it back)") : "the scan shows the wrong cards? tap to mark it"}">\uD83D\uDC4E</span>` : ""}</div>` +
        `<div class="prow${miss ? " dim" : ""}">` + rows.map((x) => { const bt = String(flash(x.c) || x.bid), sz = bt.length > 7 ? " xl" : bt.length > 5 ? " l" : "";
          const cx = typeof saleCtx === "function" ? saleCtx(r, x.c) : undefined, rd = x.b ? readOf(x.bid, x.mkt, cx) : null;
          return `<span class="pb${x.b ? "" : " wait"}${flash(x.c) ? " fl" + (FLASH.bad ? " bad" : "") : ""}${lotC === x.c ? " lot" : ""}${pri === x.c ? " pri" : ""}" data-t="bid" data-c="${x.c}"${lotC === x.c ? ' title="the condition the Whatnot lot says"' : ""}><em data-pb="${x.c}" style="color:${col(x.c)}">${x.c}${lotC === x.c ? "<sup>lot</sup>" : ""}${nmTag(rd)}</em>` +
            `<b class="${sz.trim()}">${esc(bt)}</b>` +
            mktLine(rd, x.mkt, money, x.by) + `<small><i>b/e</i>${esc(beOf(x.mkt, cx))}</small></span>`; }).join("") +
        `</div>` +
      `</div>` +
      (miss ? `<div class="pmiss">${esc(miss)}</div>` : "") +
      `<div class="pi">` + (jm ? langBtn(r).replace('class="lg ', 'class="lg mis ') : langBtn(r)) +
        `<div class="pn pt">${pps}<b>${jm ? '<i class="pjn" title="the scan read a Japanese card: these are English prices">JP</i>' : jc ? `<i class="pjn${jq ? "" : " jc"}" title="a Japanese card">${jq ? "JP?" : "JP"}</i>` : ""}${/^[⚠↑]/.test(comp) ? '<i class="pov" title="' + esc(comp) + '">' + comp[0] + '</i>' : ""}${esc(r.n)}</b><span>${esc(r.s)}${r.sealed ? " · sealed" + (r.kind ? " " + esc(r.kind) : "") : " · #" + esc(r.num)}${state ? " · " + state : ""}</span>${comp ? `<span class="pcomp${/^[⚠↑]/.test(comp) ? " over" : ""}" title="comp from the cheapest listing and the last sales: a thin card, or a market over what it sells for">${esc(comp)}</span>` : ""}</div>` +
        (n > 1 ? `<span class="st" data-t="choices" title="the likely cards, as pictures">&#8801;</span>` : "") +
        tools +
      `</div>` + pchips;
    if (el.innerHTML !== html) {
      const pr0 = el.querySelector(".prow"), sx = pr0 ? pr0.scrollLeft : 0, same = el.dataset.id === r.id, lotNew = el.dataset.lot !== (lotC || "");
      el.innerHTML = html; el.dataset.id = r.id; el.dataset.lot = lotC || ""; wire(el, card);
      const pr1 = el.querySelector(".prow"); if (pr1 && same) pr1.scrollLeft = sx;
      const lt = pr1 && pr1.querySelector(".pb.lot");   // the lot's condition stays in sight
      if (lt && (!same || lotNew) && (lt.offsetLeft + lt.offsetWidth > pr1.scrollLeft + pr1.clientWidth || lt.offsetLeft < pr1.scrollLeft)) pr1.scrollLeft = Math.max(0, lt.offsetLeft - pr1.offsetLeft - 20);
      const pp = el.querySelector(".pp"), pon = pp && pp.querySelector(".pq.on");   // the chosen printing stays in sight
      if (pon && (pon.offsetLeft + pon.offsetWidth > pp.scrollLeft + pp.clientWidth || pon.offsetLeft < pp.scrollLeft)) pp.scrollLeft = Math.max(0, pon.offsetLeft - pp.offsetLeft - 4);
    }
    paintMore(card); paintStat(); sizeSoon();
  }
  // The other matches under the card, when Derek made the panel taller than the card (⤢ up: half the screen in split
  // screen): picture, name, set and number, market; a tap shows that card above (its tiles bid). Nothing is sent from here.
  function paintMore(card) {
    const w = wrap(); if (!w) return;
    const m = w.querySelector("#phonemore"); if (!m) return;
    let html = "";
    if (card && ROOM > 0 && MODE === "card") {
      const list = cands(), get = (id) => (typeof BY_ID !== "undefined" && BY_ID.get) ? BY_ID.get(id) : (typeof CARDS !== "undefined" ? CARDS.find((x) => x.id === id) : null);
      const rows = list.map((c, i) => ({ c, i, r: get(c.dataset.id) })).filter((x) => x.r && x.c !== card);
      if (rows.length) html = `<div class="pmh">${rows.length} more match${rows.length > 1 ? "es" : ""}: tap one to price it</div>` + rows.map(({ c, i, r }) => {
        const img = typeof imgOf === "function" ? imgOf(r) : "", mk = typeof openMarket === "function" ? openMarket(r) : typeof bestMarket === "function" ? bestMarket(r) : 0;
        return `<div class="pm" data-i="${i}" data-id="${esc(r.id)}"><span class="pmim">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ""}</span>` +
          `<span class="pmt"><b>${esc(r.n)}</b><span>${esc(r.s)}${r.sealed ? " · sealed" : " · #" + esc(r.num)}${(r.lang || "en") === "jp" ? " · JP" : ""}${r.r ? " · " + esc(r.r) : ""}</span></span>` +
          `<span class="pmp">${mk > 0 ? money(mk) : "–"}<small>${mk > 0 && pricePrint(r) ? esc(pricePrint(r)) : "mkt"}</small></span></div>`;
      }).join("");
    }
    if (m.innerHTML !== html) {
      m.innerHTML = html; m.scrollTop = 0;
      m.querySelectorAll(".pm").forEach((x) => { x.onclick = (e) => { e.preventDefault(); e.stopPropagation(); touched();
        const i = cands().findIndex((c) => c.dataset.id === x.dataset.id); if (i >= 0) { if (FIND) P.blur(); CUR = i; PICKED = true; SHOW_PICK = false; FORCE_ID = null; paintBar(); } }; });
    }
    sizeMore();
  }
  // ---- Chinese card read (Derek, 2026-10-29: "it's not showing me which card it is calculating against; nest the Chinese
  // price in the card art and I select the right one" -> "not every card's Chinese price, once I pick the card"): the
  // small card shows the candidates' pictures; the one Derek taps is looked up alone (that card + its other-language twin,
  // index.html zhCandsOne) and shows its Chinese sales, listings and bid. The bid is sent like the Chinese line's
  // (data-zh: the lot is logged as that card at the Chinese price, not the English market).
  let ZH_PICK = null, ZH_KEY = null, ZH_FROM = "";   // ZH_FROM "lang": 中 picked with the language button (no choices to go back to)
  const ZH_ONE = {};   // zhKey(card id, language) -> {res} or {pending}
  const zfl = () => ((window.ZH_LAST && window.ZH_LAST.fl === "ko") ? "ko" : "zh");   // the copy language on screen: Chinese, or Korean from the language button
  const zL = (fl) => (typeof FL !== "undefined" && FL[fl]) || { name: fl === "ko" ? "Korean" : "Chinese", tag: fl === "ko" ? "한" : "中" };
  const zk = (id, fl) => (typeof zhKey === "function" ? zhKey(id, fl) : fl === "ko" ? "ko:" + id : id);
  const zhActive = () => { const Z = window.ZH_LAST; return !!Z && Date.now() - Z.at < 15 * 60e3; };
  const zhById = (id) => (typeof BY_ID !== "undefined" && BY_ID.get && BY_ID.get(id)) || (typeof CARDS !== "undefined" ? CARDS.find((c) => c.id === id) : null);
  const zm = (v) => (typeof zhMoney === "function" ? zhMoney(v) : money(v));
  function zhBidOf(est) {
    try { const mf = (typeof getNum === "function" ? getNum("tgtmargin", 10) : 10) / 100, zc = { zh: true, cond: "NM" }, np = npOf(est, zc), b = wholeBid(bidForMargin(est, mf, zc), np, typeof leastProfit === "function" ? leastProfit(est, zc) : 1); return b >= 1 ? b : 0; } catch (_) { return 0; }
  }
  function zhStart(id, fl) {
    fl = fl === "ko" ? "ko" : "zh"; const key = zk(id, fl);
    const c = zhById(id); if (!c || (ZH_ONE[key] && (ZH_ONE[key].pending || Date.now() - ZH_ONE[key].at < 10 * 60e3))) return;
    const hit = typeof ZH_CACHE !== "undefined" && ZH_CACHE.get(key);
    if (hit && Date.now() - hit.at < 10 * 60e3) { ZH_ONE[key] = { res: hit.res, at: hit.at }; return; }
    if (typeof zhLookup !== "function" || typeof zhCandsOne !== "function") { ZH_ONE[key] = { res: { ok: false, fl, errs: [zL(fl).name + " price not loaded"], hits: [], sold: [] }, at: Date.now() }; return; }
    ZH_ONE[key] = { pending: true, at: Date.now() };
    zhLookup(zhCandsOne(c), fl).then((res) => { ZH_ONE[key] = { res, at: Date.now() }; try { ZH_CACHE.set(key, { res, at: Date.now() }); } catch (_) {} paintBar(); },
      (e) => { ZH_ONE[key] = { res: { ok: false, fl, errs: [e.message], hits: [], sold: [] }, at: Date.now() }; paintBar(); });
  }
  // the Chinese bids as the regular condition pills (Derek, 2026-10-29: "same UI, where I can see breakeven, so I can work
  // out my profit at the suggested bid"): one pill from the sales, one from the listings, each bid / mkt / b/e; the one the
  // price uses comes first and is solid, the other dashed
  function zhPills(pk) {
    const one = (k) => {
      const s = k === "sold" ? pk.sold : pk.list; if (!s) return "";
      const b = zhBidOf(s.est), on = pk.use === k, rz = b ? readOf(+b, +s.est, { zh: true, cond: "NM" }) : null;
      return `<span class="pb${on ? "" : " alt"}"${b ? ` data-t="zhbid" data-zh="${esc(ZH_PICK || "")}" data-mkt="${(+s.est).toFixed(2)}" data-zhsrc="${k}" data-zhlang="${zfl()}" data-bid="${b}"` : ""} title="max bid at ${zm(s.est)} from the ${zL(zfl()).name} ${k === "sold" ? "sales" : "listings"}">` +
        `<em>${zL(zfl()).tag} ${k === "sold" ? "SOLD" : "LISTED"}${nmTag(rz)}</em><b>${b ? "$" + b : "–"}</b>` +
        (rz ? mktLine(rz, s.est, zm) : `<small><i>mkt</i>${zm(s.est)}</small>`) + `<small><i>b/e</i>${esc(beOf(s.est, { zh: true, cond: "NM" }))}</small></span>`;
    };
    const ks = pk.use === "listed" ? ["listed", "sold"] : ["sold", "listed"];
    return `<div class="prow zp">${ks.map(one).join("")}</div>`;
  }
  function paintZh(el, tools) {
    const Z = window.ZH_LAST;
    if (Z.key !== ZH_KEY) { ZH_KEY = Z.key; ZH_PICK = null; ZH_FROM = ""; }
    const ids = (Z.ids || []).filter((id) => zhById(id));
    const day = (t) => (t ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");
    let html;
    if (ZH_PICK) {
      const fl = zfl(), L = zL(fl), c = zhById(ZH_PICK), one = ZH_ONE[zk(ZH_PICK, fl)] || {}, res = one.res, img = c && typeof imgOf === "function" ? imgOf(c) : "";
      let body, pk0 = null;
      if (!res) body = "";
      else if (!res.ok) body = `<div class="zl"><small class="bad">${L.name} price: ${esc((res.errs || [])[0] || "failed")}</small></div>`;
      else {
        const pk = typeof zhPick === "function" ? zhPick(res) : null, est = pk && pk.use ? (pk.use === "sold" ? pk.sold.est : pk.list.est) : 0, b = est ? zhBidOf(est) : 0;
        pk0 = { pk, b };
        // one line each (the pills below carry the averages): the prices they come from
        body = (b ? "" : `<div class="zl"><small>nothing ${L.name} on TCGplayer for this card</small></div>`) +   // the bids sit beside the picture
          (pk && pk.sold ? `<div class="zl z1${pk.use === "sold" ? " on" : ""}"><b>sold</b> <small>${(pk.soldL || res.sold).slice(0, 3).map((x) => `${zm(x.p)} ${day(x.at)}`).join(" · ")}${pk.sold.capped ? ` · capped at listed ${zm(pk.sold.est)}: asks are lower` : ""}</small></div>` : `<div class="zl z1"><small>no ${L.name} sale in the recent sales</small></div>`) +
          (res.other && res.other.length ? `<div class="zl"><small>${res.other.length} left out: another card of the same Chinese set (${esc([...new Set(res.other.map((o) => o.num))].slice(0, 3).join(", "))})</small></div>` : "") +
          (pk && pk.list ? `<div class="zl z1${pk.use === "listed" ? " on" : ""}"><b>listed</b> <small>${pk.list.all.map(zm).join(" · ")}</small></div>` : `<div class="zl z1"><small>no ${L.name} listing right now</small></div>`) +
          (typeof zhRefHTML === "function" ? `<div class="zl">${zhRefHTML(res, est, "small")}</div>` : "");   // EN / JP market: CN above JP means the CN comps are off
      }
      const pills = res && res.ok && pk0 && pk0.b ? zhPills(pk0.pk) : `<div class="prow zp"><span class="pb wait"><em>${L.tag}</em><b>…</b><small>${res ? "nothing " + L.name : "checking"}</small></span></div>`;
      html = `<div class="pc"><div class="pimg" title="double-tap to see it large">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ""}<span class="pbadges"><span class="pbadge holo">${L.tag} ${L.name.toUpperCase()}</span></span></div>${pills}</div>` +
        `<div class="pi">${c ? langBtn(c, fl) : ""}<div class="pn pt"><b>${esc(c ? c.n : ZH_PICK)}</b><span>${esc(c ? c.s : "")} · #${esc(c ? c.num : "")}${c && (c.lang || "en") === "jp" ? " · JP" : ""}${res && res.ok ? ` · ${res.sold.length} sold · ${res.hits.length} listed` : res ? "" : ' · <i class="wt">checking TCGplayer…</i>'}</span></div>` +
        `${ZH_FROM === "lang" ? "" : `<span class="st" data-t="zhback" title="back to the cards">&#8801;</span>`}${tools}</div>` + body;
    } else {
      const items = ids.slice(0, 8).map((id) => {
        const c = zhById(id), img = typeof imgOf === "function" ? imgOf(c) : "";
        return `<span class="pki" data-t="zhpick" data-id="${esc(id)}"><span class="pkim">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ""}</span>` +
          `<em>${esc(c.n)}</em><small>${esc(c.s)} #${esc(c.num)}${(c.lang || "en") === "jp" ? " JP" : ""}</small><small class="pkz">中 price</small></span>`;
      }).join("");
      html = `<div class="pk"><div class="pkrow">${items}<span class="pks" data-t="search" title="search"><b>&#128269;</b>search</span></div></div>`;
    }
    if (el.innerHTML !== html) {
      el.innerHTML = html; el.dataset.id = "";
      const on = (t, f) => el.querySelectorAll(`[data-t="${t}"]`).forEach((x) => { x.onclick = (e) => { e.preventDefault(); e.stopPropagation(); touched(); f(x); }; });
      on("zhpick", (x) => { ZH_PICK = x.dataset.id; zhStart(ZH_PICK); paintBar(); });
      on("zhback", () => { ZH_PICK = null; paintBar(); });
      on("lang", (x) => { if (!x.classList.contains("one")) langTo(x.dataset.id, x.dataset.to); });
      on("zhbid", (x) => { if (typeof copyAmt === "function") copyAmt(x.dataset.bid, x.classList.contains("pb") ? x.querySelector("b") : x); });
      const sx = el.querySelector('[data-t="search"]'); if (sx) sx.onclick = (e) => { e.preventDefault(); e.stopPropagation(); startFind(); };
    }
  }
  window.addEventListener("cardcomp-zh", () => { paintBar(); paintAlerts(); });
  document.addEventListener("input", (e) => { if (e.target && e.target.id === "q" && window.ZH_LAST) { window.ZH_LAST = null; } if (e.isTrusted && e.target && e.target.id === "q" && READ_JP) READ_JP.off = true; }, true);   // typing a search leaves the Chinese view

  function paintPicker(el, tools) {
    if (OPENED && OPENED.isConnected && OPENED.classList.contains("open")) { const r0 = OPENED.querySelector(".row"); if (r0) r0.click(); } OPENED = null;
    const list = cands(), g = list.findIndex((c) => c.classList.contains("autosug"));
    const order = g > 0 ? [list[g], ...list.filter((_, i) => i !== g)] : list;   // the best guess first
    const read = (($("#q") || {}).value || "").trim();
    const items = order.slice(0, 10).map((c) => {
      const r = typeof CARDS !== "undefined" ? CARDS.find((x) => x.id === c.dataset.id) : null; if (!r) return "";
      const img = typeof imgOf === "function" ? imgOf(r) : "", m = typeof openMarket === "function" ? openMarket(r) : typeof bestMarket === "function" ? bestMarket(r) : 0;
      return `<span class="pki${c.classList.contains("autosug") ? " g" : ""}" data-t="pick" data-id="${esc(r.id)}">` +
        `<span class="pkim">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ""}${(r.lang || "en") === "jp" ? '<i class="pkj">JP</i>' : ""}</span>` +
        `<em>${esc(r.n)}</em><small>${esc(r.s)} #${esc(r.num)}</small><small class="pkp">${m > 0 ? money(m) : ""}</small>${m > 0 && pricePrint(r) ? `<small class="pkf">${esc(pricePrint(r))}</small>` : ""}</span>`;
    }).join("");
    // RECOG the "wrong" mark on the pick row: a small thumbs-down pinned to the row's top right corner, over the row, not in it
    // (Derek, 2027-01-01, on the first cut's 38 px tile: "feels too intrusive. Takes up so much space"). In sight without
    // scrolling, no tile moves for it. It stays for the life of this list and is gone with a new list.
    const sig = order.slice(0, 10).map((c) => c.dataset.id).join(",");
    if (WRONG && !WRONG.sig && wrongShown()) WRONG.sig = sig;
    const wt = WRONG && WRONG.sig === sig ? `<span class="pkw${WRONG.on ? " on" : ""}" data-t="wrong" title="none of these is the card? tap to mark the scan">\uD83D\uDC4E</span>` : "";
    const html = `<div class="pk"><div class="pkrow">${items}<span class="pks" data-t="search" title="search"><b>&#128269;</b>search</span></div>${wt}</div>`;
    if (el.innerHTML !== html) {
      el.innerHTML = html; el.dataset.id = "";
      const wx = el.querySelector('[data-t="wrong"]'); if (wx) wx.onclick = (e) => { e.preventDefault(); e.stopPropagation(); P.wrongTap(); };   // RECOG
      el.querySelectorAll('[data-t="pick"]').forEach((x) => { x.onclick = (e) => { e.preventDefault(); e.stopPropagation(); touched();
        const i = cands().findIndex((c) => c.dataset.id === x.dataset.id); if (i >= 0) { CUR = i; PICKED = true; SHOW_PICK = false; FORCE_ID = null; paintBar(); } }; });
      const sx = el.querySelector('[data-t="search"]'); if (sx) sx.onclick = (e) => { e.preventDefault(); e.stopPropagation(); startFind(); };
    }
  }
  function wire(el, card) {
    const on = (t, f) => el.querySelectorAll(`[data-t="${t}"]`).forEach((x) => { x.onclick = (e) => { e.preventDefault(); e.stopPropagation(); f(x); }; });
    // the picture and name no longer open the full view (Derek, 2026-11-04: "I tap the card to confirm which card it is
    // and it expands"): 🔍 opens it; holding a picture shows it large (peek, in wrap())
    on("print", (x) => {   // the printing chip: picks that printing in the open card; the grid, pills and fast read follow
      touched();
      const c = card && Array.from(card.querySelectorAll(".pchips .pchip")).find((p) => p.dataset.k === x.dataset.k);
      if (c) { USER_PRINT[card.dataset.id] = x.dataset.k; c.click(); paintBar(); }
    });
    on("bid", (x) => {
      touched();
      const b = card && (x.dataset.c === "SEALED" ? card.querySelector(".maxbid .bidtbl .cpy[data-bid]") : card.querySelector(`.condgrid .bd.cpy[data-cond="${x.dataset.c}"]`));
      if (b) b.click();
      else if (FIND && card) ensureOpen(card);   // typed in the box: the card is not open yet; this opens it (the keyboard goes), tap again to bid
      else setMode("list");
    });
    on("toggle", () => setMode(MODE === "card" ? "list" : "card"));
    on("lang", (x) => { if (!x.classList.contains("one")) langTo(x.dataset.id, x.dataset.to); });
    on("choices", () => { touched(); SHOW_PICK = true; paintBar(); });
    // focusable window first: Chromium holds focus events in an unfocused window, so the box would never take the keyboard
    on("search", () => startFind());
    on("full", () => { if (FIND) endFind(true); else setMode("list"); });
    const list = cands(), i = list.indexOf(card), n = list.length;
    on("prev", () => { touched(); CUR = (i - 1 + n) % n; paintBar(); });
    on("next", () => { touched(); CUR = (i + 1) % n; paintBar(); });
  }
  // alerts from the lot strip, the only part of it the small card shows: a tagged buyer leading, over your max, priced
  // out (with its "bid $N" button, which taps the strip's own), a late tap
  function paintAlerts() {
    const w = wrap(); if (!w) return;
    const al = w.querySelector("#phonealert"), ls = $("#lotstrip");
    const out = [];
    if (ls && ls.style.display !== "none") {
      for (const el of ls.querySelectorAll("span,div")) {
        const t = (el.childElementCount ? "" : el.textContent || "").replace(/\s+/g, " ").trim();
        if (el.classList.contains("lsweak") && window.weakNow && window.weakNow()) continue;   // already on the goal line and READ
        if (/^⚠ /.test(t)) out.push(`<span class="na">${esc(t)}</span>`);
        else if (/^over your \$/.test(t) || /^priced out/.test(t)) out.push(`<span>${esc(t)}</span>`);
        else if (/^late tap/.test(t)) out.push(`<span class="na">late tap: counted for the card that just sold</span>`);
      }
      if (ls.querySelector(".lotnudge")) out.push(`<button data-t="nudge">${esc(ls.querySelector(".lotnudge").textContent.trim())}</button>`);
    }
    // Chinese card read: the Chinese copy price from the auto line (sold / listed average) with its bid, on the small card
    const am = $("#automsg"), zh = am && am.querySelector(".zhauto");
    if (window.ZH_LAST) { /* the small card shows each candidate with its own Chinese price (paintZh) */ }
    else if (zh) {
      const zb = zh.querySelector(".zhbid"), txt = (zh.textContent || "").replace(zb ? zb.textContent : "", "").replace(/\s+/g, " ").trim();
      out.push(`<div class="pzh"><span>中 ${esc(txt)}</span>${zb ? `<button data-t="zhbid">${esc(zb.textContent.trim())}</button>` : ""}</div>`);
    } else if (am && /chinese/i.test(am.textContent || "") && typeof window.zhLookup === "function" && fromRead()) out.push(`<div class="pzh"><span>中 Chinese card: checking Chinese copy prices on TCGplayer…</span></div>`);
    { const al2 = altLine(); if (al2) out.unshift(al2); }
    { const ln = langLine(); if (ln) out.unshift(ln); }
    // the desktop's bid settings not read for 15 min: the bids may differ from the desktop. A short dropout says nothing
    if (typeof BIDSET !== "undefined" && BIDSET.why && Date.now() - (BIDSET.okAt || performance.timeOrigin) > 9e5) out.unshift(`<div class="pwarn">⚠ Bid settings not read (${esc(BIDSET.why)}): bids may differ from the desktop</div>`);
    if (WARN && WARN.until > Date.now()) out.unshift(`<div class="pwarn">${esc(WARN.txt)}</div>`);
    // The screen reader (Android Accessibility) is off: bids are only copied, never entered in Custom, and no lot is read
    // (Derek, 2026-11-30: "tapping prices no longer puts the price in Custom", right after an app update: Android had turned
    // the service off, and nothing said so). Checked on every paint and every 10 s.
    let rd = true; try { rd = cfg().reader !== false; } catch (_) {}
    if (!rd) out.unshift(`<div class="pwarn">⚠ Custom fill is OFF: the CardComp screen reader is off (an app update can switch it off). Settings › Accessibility › CardComp: turn it on. Bids are only copied until then.</div>`);
    const html = [...new Set(out)].join("");
    if (al.innerHTML !== html) {
      al.innerHTML = html;
      const b = al.querySelector('[data-t="nudge"]'); if (b) b.onclick = (e) => { e.preventDefault(); touched(); const n = $("#lotstrip .lotnudge"); if (n) n.click(); };
      const te = al.querySelector('[data-t="toen"]'); if (te) te.onclick = (e) => { e.preventDefault(); const fc = focusCard(); READ_LANG = null; if (fc) langTo(fc.dataset.id, "en"); paintAlerts(); };
      const ab = al.querySelector('[data-t="alt"]'); if (ab) ab.onclick = (e) => { e.preventDefault(); const c = ALT && zhById(ALT.id); KEEP = ALT = null; if (c) showCard(c); paintAlerts(); };
      const zb = al.querySelector('[data-t="zhbid"]'); if (zb) zb.onclick = (e) => { e.preventDefault(); touched(); const o = $("#automsg .zhauto .zhbid"); if (o) o.click(); };
      sizeSoon();
    }
  }
  P.alertsNow = paintAlerts;   // tests
  setInterval(() => { try { paintAlerts(); sizeSoon(); } catch (_) {} }, 10000);   // the screen reader can go off without any page event
  { const ls = $("#lotstrip"); if (ls) new MutationObserver(() => paintAlerts()).observe(ls, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["style"] }); }
  // the auto line is rebuilt on every paint (#automsg is replaced): watch its container, which auto-ui creates once
  { const watchLine = () => { const al = $("#autoline"); if (!al) return setTimeout(watchLine, 1000); new MutationObserver(() => paintAlerts()).observe(al, { childList: true, subtree: true, characterData: true }); paintAlerts(); }; watchLine(); }

  // status line under the card: what was read and how sure ("read Ralts · reverse holo → 3 of 27, no number"), and the frame
  function paintStat() {
    const w = wrap(); if (!w) return;
    const st = w.querySelector("#phonestat"), am = $("#automsg");
    let t = am ? am.textContent.replace(/\s+/g, " ").trim() : "";
    t = t.replace(/^read now: /, "").replace(/^press read.*$/, "").replace(/^waiting for the next lot$/, "");
    const b00 = am && am.querySelector(".bad");
    // the small card shows only what needs attention: a read in progress, no card seen, or an error; the full view shows all of it
    if (MODE === "card" && !/^(reading|no card)/i.test(t) && !(b00 && b00.textContent.trim() === (am.textContent || "").trim())) t = "";
    const b0 = am && am.querySelector(".bad"), bad = b0 && b0.textContent.trim() === am.textContent.trim();   // red only when the whole line is an error
    let html = t ? (bad ? `<span class="bad">${esc(t)}</span>` : esc(t)) + (P.lastFrame ? ' · <a class="fr" href="#">frame</a>' : "") : "";
    pmPaint();
    if (NOTE && NOTE.until > Date.now()) html = NOTE.ok ? `<span class="okn">${esc(NOTE.txt)}</span>` : `<span class="bad">${esc(NOTE.txt)}</span>`;
    if (st.innerHTML !== html) st.innerHTML = html;   // only on change: this runs from a body observer
  }
  // the Custom sheet result from the app: {ok} entered (Derek presses Submit), {why:"under", min}, {why:"sold"}, or why it could not
  let NOTE = null;
  let WARN = null;   // {txt, until}: a big red warning on the small card (Max Bid off: nothing entered)   // {txt, until}: a short message on the small card (why the Custom fill did not happen)
  // Pre-bid on the phone (Derek, 2027-01-01: "I want to add prebids to mobile too"). A bid tapped after the lot is over cannot
  // go into Custom, so the status line offers it as a pre-bid on the listing that lot came from: one more tap opens Whatnot's
  // "Place your Bid" box and enters the amount (WhatnotReader.prebid). Submit is always his own tap in Whatnot. Nothing is
  // offered without the app's prebid call (an older app), a lot that is over, and its title.
  let PB_AMT = 0;
  const note = (n, ms) => { NOTE = Object.assign(n, { until: Date.now() + ms }); paintStat(); sizeSoon(); setTimeout(() => { paintStat(); sizeSoon(); }, ms + 100); };
  // Between lots the bid buttons ARE the pre-bid buttons (Derek, 2027-01-02: the offer as a line of text at the bottom "feels
  // like an afterthought"). For 90 s after a lot of this seller ends they wear a teal PRE-BID ribbon, and the same tap he
  // always makes fills Whatnot's pre-bid box instead of the Custom box. Nothing moves or changes size. The first 400 ms
  // after the lot ends stay a normal bid tap ("sold"), so a finger already on its way never starts a pre-bid.
  const PRE_MS = 90e3, PRE_GUARD = 400;
  function preOK() {
    if (typeof A.prebid !== "function" || !lot || !lot.ended || !lot.title || lot.title === "(untitled lot)") return false;
    if (!SELLER || lot.seller !== SELLER || !LOT_END_AT) return false;
    const age = Date.now() - LOT_END_AT;
    return age >= PRE_GUARD && age <= PRE_MS;
  }
  P.preOK = preOK;
  function prebidSend(amount) {
    const amt = Math.floor(+amount) || 0;
    if (!(amt >= 1) || amt !== +amount) { note({ act: "done", txt: "Nothing entered: not a whole dollar amount" }, 6000); return; }
    if (NOTE && NOTE.act === "wait" && NOTE.until > Date.now()) return;   // one at a time: the box is still opening
    PB_AMT = amt;
    const cond = (typeof LAST_TAP !== "undefined" && LAST_TAP && LAST_TAP.cond) || "NM";
    // the app checks the seller again on Whatnot's own screen, and that the lot is still shown as over
    let r = {}; try { r = JSON.parse(A.prebid(String(lot.title), String(lot.seller), String(amt)) || "{}"); } catch (e) { r = { ok: false, why: e.message }; }
    if (r.pending) { FLASH = { txt: "…", cond, until: Date.now() + 15000 }; paintBar(); note({ ok: true, act: "wait", txt: "opening the pre-bid box…" }, 15000); }
    else P.prebidAck(r);
  }
  P.prebidAck = function (r) {
    r = r || {};
    FLASH = { txt: r.ok ? "in box ✓" : r.left ? "check box!" : "not entered", bad: !r.ok, cond: (FLASH && FLASH.cond) || "NM", until: Date.now() + (r.ok ? 4000 : 6000) }; paintBar(); setTimeout(paintBar, 6100);
    // the result comes first: the line is one row and its end is cut on a narrow panel
    // an amount that may be left in a box, or a box open for another listing, is the big red warning: the status line is
    // hidden in the list and at the smallest sizes, and a later note could write over it
    const loud = (txt) => { WARN = { txt, pb: true, until: Date.now() + 20000 }; paintAlerts(); sizeSoon(); setTimeout(() => { paintAlerts(); sizeSoon(); }, 20100); };
    if (!r.ok && r.left) loud("⚠ CHECK THE PRE-BID BOX in Whatnot: " + (PB_AMT ? "$" + PB_AMT : "an amount") + " may still be in it. Clear it or close it unless you want it.");
    else if (!r.ok && r.open) loud("⚠ CLOSE THE PRE-BID BOX in Whatnot: it is not for this lot's listing. Nothing entered.");
    if (r.ok) note({ ok: true, act: "done", txt: "$" + (+r.amount || "") + " in the box · check, then Submit" + (r.name ? " · " + String(r.name).slice(0, 40) : "") }, 15000);
    else { log("pre-bid: " + (r.why || "?")); note({ act: "done", txt: (r.left ? "CHECK THE BOX: " + (PB_AMT ? "$" + PB_AMT : "an amount") + " may be in it · " : "Nothing entered: ") + String(r.why || "not done").slice(0, 80) }, r.left ? 20000 : 9000); }
  };
  P.bidAck = function (r) {
    r = r || {}; toApp(Object.assign({ type: "cardcomp-bid-ack" }, r)); flashBid(r);
    // Max bids only (Derek, 2026-10-29): the app switches Whatnot's Max Bid on; when it could not, it entered nothing and
    // the small card says so loudly, so an exact bid is never placed by accident
    if (!r.ok && r.why === "exact") { WARN = { txt: "⚠ Max Bid is OFF in Whatnot. Nothing entered: turn Max Bid on, then tap the bid again.", until: Date.now() + 20000 }; paintAlerts(); sizeSoon(); setTimeout(() => { paintAlerts(); sizeSoon(); }, 20100); }
    else if (r.ok && r.maxOn) { WARN = null; paintAlerts(); NOTE = { txt: "Max Bid was off in Whatnot: switched it on. Check, then Submit.", until: Date.now() + 8000, ok: true }; paintStat(); sizeSoon(); setTimeout(() => { paintStat(); sizeSoon(); }, 8100); }
    else if (r.ok && !(WARN && WARN.pb && WARN.until > Date.now())) { WARN = null; paintAlerts(); }
    if (!r.ok && r.why && !/^(copied|under|sold|exact)$/.test(r.why)) { NOTE = { txt: "Custom box: " + r.why + " (bid copied, paste it)", until: Date.now() + 9000 }; paintStat(); sizeSoon(); setTimeout(() => { paintStat(); sizeSoon(); }, 9100); }
    // the app switches the sheet's Max Bid on (Derek: max bids only); if it could not, Submit would place an exact bid
    if (r.ok && r.exact) { NOTE = { txt: "Max Bid is still OFF in Whatnot: switch it on before Submit, or it places an exact bid of the full amount.", until: Date.now() + 12000 }; paintStat(); sizeSoon(); setTimeout(() => { paintStat(); sizeSoon(); }, 12100); }
  };
  function flashBid(r) {
    const txt = r && r.ok ? "in Whatnot ✓" : r && r.why === "under" && r.min ? "need $" + r.min : r && r.why === "sold" ? "sold" : r && r.why === "exact" ? "max off!" : "copied ✓";
    if (r && !r.ok && r.why && !/^(copied|under|sold)$/.test(r.why)) log("custom fill: " + r.why);
    FLASH = { txt, cond: (typeof LAST_TAP !== "undefined" && LAST_TAP && LAST_TAP.cond) || "NM", until: Date.now() + 2500 }; paintBar(); setTimeout(paintBar, 2600);
  }
  const own = () => { OWN = { at: Date.now(), lot: lot && !lot.ended ? lot.startedAt : null }; };
  document.addEventListener("pointerdown", (e) => { if (e.isTrusted && e.target && e.target.closest && e.target.closest("#phonecard,#results,#phonemore")) own(); }, true);
  document.addEventListener("input", (e) => { if (e.isTrusted && e.target && e.target.id === "q") own(); }, true);
  let barTimer = 0;
  const results = $("#results");
  const mo = new MutationObserver((recs) => {
    if (recs.some((x) => x.type === "childList" && x.target === results)) {   // new results: back to the best guess / the picker
      CUR = -1; OPENED = null; SHOW_PICK = false;
      if (OWN_RENDER) OWN_RENDER = false;
      else if (fromRead()) {
        FILL_AT = Date.now();
        if (keepOn()) { keepAgain(); ANS = ALT ? ALT.id : null; }
        else { PICKED = false; FORCE_ID = null; const a = $("#results .card.autosug") || cands()[0]; ANS = a ? a.dataset.id : null; }
      } else { PICKED = false; FORCE_ID = null; KEEP = ALT = null; ANS = null; }
    }
    clearTimeout(barTimer); barTimer = setTimeout(paintBar, 120);
  });
  if (results) mo.observe(results, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  let statT = 0;
  new MutationObserver(() => { clearTimeout(statT); statT = setTimeout(() => { paintStat(); sizeSoon(); }, 80); })
    .observe(document.body, { childList: true, subtree: true, characterData: true });
  { const ls = $("#lotstats"); if (ls) new MutationObserver(() => { if (getComputedStyle(ls).display !== "none" && MODE === "card") setMode("list"); }).observe(ls, { attributes: true, attributeFilter: ["style", "class"] }); }
  P.dumpNote = function (txt) { const w = wrap(); if (w) { const st = w.querySelector("#phonestat"); st.textContent = txt; sizeSoon(); } };

  // ---------------------------------------------------------------- hello
  function hello() {
    try { const q = $("#q"); if (q && document.activeElement === q) q.blur(); } catch (_) {}   // the page focuses the box at load: no keyboard until Derek taps it
    toApp({ type: "cardcomp-ext-ready" });   // the app shows the auto line, asks for state and status, sends bids our way
    state(); status();
    try { if (typeof A.room === "function") ROOM = +A.room() || 0; } catch (_) {}   // a reload: the room Derek gave the panel
    try { if (napi() >= 9) { DOCK = !!A.docked(); document.body.classList.toggle("ph-dock", DOCK); } } catch (_) {}
    setMode("card", true);
  }
  // CardComp needs its catalog before results can render; the handshake itself can go at once
  if (document.readyState === "complete") hello(); else window.addEventListener("load", hello);
  loadReader();
  setTimeout(pmLoad, 2500);   // the fingerprint model (about 30 MB once, then cached): after the page has settled
  P.ver = VER;
  log("bridge " + VER + " up");
})();

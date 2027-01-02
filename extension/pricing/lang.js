// "Other languages" page (Derek, 2026-12-30): Japanese, Chinese and Korean cards run through the sifter, read by
// CardComp, shown scan beside match, confirmed by him one at a time. Runs in the extension page.
// READS ONLY: the Scan & Identify batch list and a batch's items through a background Seller Portal tab (inAllowed in
// intake-core.js lists the requests; this page has no push), each scan photo, CardComp's catalog, and the card reader
// (his own API key). It writes nothing to TCGplayer or the Pull Sheet; his taps are kept in this browser only.
// Everything from TCGplayer or the reader is shown with textContent.
(() => {
  const PORTAL = "https://sellerportal.tcgplayer.com/scan-identify";
  const CATALOG = "https://pm-derek.github.io/cardcomp/data.json";
  const MAX_ITEMS = 600, AT_ONCE = 3, SAVE_EVERY = 10, FAILS_STOP = 5;
  const $ = (id) => document.getElementById(id);
  const get = (k) => new Promise((res) => chrome.storage.local.get(k, (x) => res(x || {})));
  // a save that failed is said on screen (Derek, 2027-01-02: "i keep reconfirming cards that i had already confirmed"): resolves with the reason, "" when saved
  const put = (o) => new Promise((res) => { try { chrome.storage.local.set(o, () => res(chrome.runtime.lastError ? String(chrome.runtime.lastError.message || "not saved") : "")); } catch (e) { res(String(e && e.message || e)); } });
  const ME = Math.random().toString(36).slice(2) + Date.now().toString(36);   // this open page: a save by another CardComp tab is taken over, never written over
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const when = (iso) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const LANG = LG_LANGS;
  let S = { tab: null, batch: null, items: [], rows: [], reads: {}, picks: {}, fix: {}, price: {}, print: {}, made: null, jp: null, idx: null, busy: false, stop: false, tab2: "todo", run: 0, keep: new Set(), go: null, sel: {}, anchor: 0 };

  document.querySelectorAll("button.q").forEach((b) => { b.onclick = () => { const h = $(b.getAttribute("aria-controls")), on = h.hidden; h.hidden = !on; b.setAttribute("aria-expanded", String(on)); }; });

  // ---- TCGplayer reads, through a background Seller Portal tab (as the Intake page does) ----
  function portalTab() {
    if (S.tab) return new Promise((res) => chrome.tabs.get(S.tab, (t) => { if (chrome.runtime.lastError || !t || !/^https:\/\/sellerportal\.tcgplayer\.com\//i.test(t.url || "")) { S.tab = null; res(portalTab()); } else res(S.tab); }));
    return new Promise((res, rej) => {
      chrome.tabs.create({ url: PORTAL, active: false }, (tab) => {
        if (!tab) return rej(new Error("couldn't open the Seller Portal"));
        const stop = setTimeout(() => { chrome.tabs.onUpdated.removeListener(on); rej(new Error("the Seller Portal didn't load in 60 s")); }, 60000);
        function on(id, info, t) {
          if (id !== tab.id || info.status !== "complete") return;
          chrome.tabs.onUpdated.removeListener(on); clearTimeout(stop);
          if (!/^https:\/\/sellerportal\.tcgplayer\.com\/scan-identify/i.test(t.url || "")) { chrome.tabs.remove(tab.id); return rej(new Error("the Seller Portal went to another page (signed out?)")); }
          S.tab = tab.id; res(tab.id);
        }
        chrome.tabs.onUpdated.addListener(on);
      });
    });
  }
  window.addEventListener("pagehide", () => { if (S.tab) chrome.tabs.remove(S.tab, () => void chrome.runtime.lastError); });
  /** One read from Scan & Identify. Only the reads this page needs, and only if the Intake page's own list allows them. */
  const LG_READS = [/^search\/batch\/summaries$/, /^search\/batch\/\d{1,12}\/matched-items$/, /^search\/batch\/\d{1,12}\/unidentified-items$/];
  async function ql(path, body) {
    const url = QL + path;
    if (!LG_READS.some((r) => r.test(path)) || !inAllowed("POST", url)) throw new Error("not an allowed read: " + path);
    const tabId = await portalTab();
    const out = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", args: [{ url, body: JSON.stringify(body) }],
      func: async (a) => {
        try {
          const r = await fetch(a.url, { method: "POST", credentials: "include", cache: "no-store", headers: { "content-type": "application/json" }, body: a.body });
          return { status: r.status, text: await r.text() };
        } catch (e) { return { status: 0, text: String(e && e.message || e) }; }
      } });
    const r = out && out[0] && out[0].result;
    if (!r) throw new Error("the Seller Portal tab gave no answer");
    if (r.status === 401 || r.status === 403) throw new Error("TCGplayer refused: sign in to the Seller Portal in this Chrome, then try again");
    if (r.status !== 200) throw new Error("TCGplayer answered HTTP " + r.status);
    try { return JSON.parse(r.text); } catch (_) { throw new Error("TCGplayer's answer wasn't readable"); }
  }

  // ---- batches ----
  $("list").onclick = async () => {
    if (S.busy) return;
    $("list").disabled = true; $("lst").className = ""; $("lst").textContent = "Reading your batches…";
    try {
      const r = await ql("search/batch/summaries", { pageIndex: 0, pageSize: 15, sortBy: "CreatedAt", isAscending: false, filters: [] });
      const tb = $("batches").tBodies[0]; tb.replaceChildren();
      for (const b of (r && r.batchSummaries) || []) {
        if (!(Number(b.id) > 0)) continue;
        const tr = el("tr", "pickme");
        tr.append(el("td", "", String(b.name || b.id)), el("td", "", b.createdAt ? when(b.createdAt) : ""), el("td", "n", String(b.totalItemCount || 0)), el("td", "n", String(b.unidentifiedItemsCount || 0)));
        tr.onclick = () => openBatch({ id: Number(b.id), name: String(b.name || b.id) });
        tb.append(tr);
      }
      $("batches").hidden = false; $("lst").textContent = tb.rows.length ? "Tap the batch with the Japanese, Chinese or Korean cards." : "No batches found.";
    } catch (e) { $("lst").className = "err"; $("lst").textContent = "Couldn't read your batches: " + e.message; }
    $("list").disabled = false;
  };

  async function allItems(id) {
    const out = [], seen = new Set();
    for (const kind of ["matched-items", "unidentified-items"]) {
      for (let page = 1; page <= 10; page++) {
        const body = kind === "matched-items" ? { page, pageSize: 100, q: "", sortColumn: "sequenceId", sortDirection: "desc" } : { page, pageSize: 100, sortColumn: "sequenceId", sortDirection: "desc" };
        const r = await ql("search/batch/" + id + "/" + kind, body);
        const list = (r && r.results) || [];
        for (const it of list) { const k = Number(it.batchItemId); if (!(k > 0) || seen.has(k) || Number(it.batchId || id) !== id) continue; seen.add(k); out.push(Object.assign({}, it, kind === "unidentified-items" ? { matched: false, confidence: "None" } : {})); }
        if (list.length < 100) break;
      }
    }
    return out.sort((a, b) => (a.sequenceId || 0) - (b.sequenceId || 0));
  }

  // a scan he finished by hand (its reading failed, he found the card himself) is done: never read, or paid for, again
  const isRead = (id) => { const r = S.reads[id], p = S.picks && S.picks[id]; return !!((r && (r.name || r.blank)) || (p && !p.none && p.hand)); };
  /** Tap on a batch: reads its list of scans (free) and shows what is saved. Reading the photos is a second tap. */
  async function openBatch(b) {
    if (S.busy) { $("lst").className = "warn"; $("lst").textContent = "Still working on batch " + (S.batch ? S.batch.name : "") + ". Press Stop reading first."; return; }
    S.busy = true; S.stop = false; S.batch = b; S.rows = []; S.items = []; S.keep = new Set(); S.go = null; S.sel = {}; S.anchor = 0; ++S.run;
    $("work").hidden = false; $("bname").textContent = "Batch " + b.name; $("rows").replaceChildren(); $("tiles").replaceChildren(); $("tabs").replaceChildren(); $("read").hidden = true;
    const st = $("rst"); st.className = ""; st.textContent = "Reading the batch…";
    try {
      const s = await get(["recogKey", "recogModel", "lgB" + b.id]);
      if (!s.recogKey) throw new Error("no card reader key saved. Add it on the Home page, under the card reader.");
      const saved = s["lgB" + b.id] || {}; S.reads = saved.reads || {}; S.picks = saved.picks || {}; S.fix = saved.fix || {}; S.price = saved.price || {}; S.print = saved.print || {}; S.made = saved.made || null; S.jp = null; S.again = false; S.jpBusy = false; $("jst").textContent = ""; $("jst").className = "";
      S.items = await allItems(b.id); S.at = saved.at || 0; S.changed = saved.changed || {};
      if (!S.items.length) throw new Error("this batch has no scans");
      if (recheck()) await save(); else saveLine("");
      if (S.items.length > MAX_ITEMS) throw new Error("this batch has " + S.items.length + " scans, more than this page reads at once (" + MAX_ITEMS + ")");
      if (!S.idx) {
        st.textContent = "Loading CardComp's card list…";
        const r = await fetch(CATALOG, { cache: "no-cache" }); if (!r.ok) throw new Error("CardComp's card list didn't load (HTTP " + r.status + ")");
        const d = await r.json(); S.idx = lgIndex(d && d.cards);
        // which Japanese set an English set came from: CardComp's own table, read from its page; without it the choices just carry no "Sifter agrees"
        try { const h = await fetch(CATALOG.replace(/data\.json$/, "index.html"), { cache: "no-cache" }); if (h.ok) S.idx.twins = lgParseTwins(await h.text()); } catch (_) { /* no vote */ }
        if (S.idx.n < 5000) { S.idx = null; throw new Error("CardComp's card list looks incomplete"); }
      }
      const todo = S.items.filter((it) => !isRead(it.batchItemId));
      S.go = { model: s.recogModel || "sonnet", key: s.recogKey };
      st.textContent = todo.length ? S.items.length + " scans in this batch, " + todo.length + " not read yet. Reading uses your card reader key, about a cent a scan or less." : "✓ All " + S.items.length + " scans read.";
      if (!todo.length) st.className = "ok";
      $("read").hidden = !todo.length; $("read").textContent = "Read " + todo.length + " scan" + (todo.length === 1 ? "" : "s");
    } catch (e) { st.className = "err"; st.textContent = "Stopped: " + e.message; }
    S.busy = false; paint();
  }
  /** His second tap: read every scan photo not read yet. Stops on a refused key and after 5 failures in a row. */
  $("read").onclick = async () => {
    if (S.busy || !S.batch || !S.go) return;
    S.busy = true; S.stop = false; const run = ++S.run, b = S.batch, go = S.go, st = $("rst");
    $("read").hidden = true; st.className = "";
    try {
      if (typeof recogReadOnce !== "function" || typeof RECOG_GAMES !== "object") throw new Error("the card reader isn't part of this extension");
      const sch = JSON.parse(JSON.stringify(RECOG_GAMES.pkmn.schema));   // the stream reader's answer shape, plus the two languages he also scans (2026-12-31)
      if (sch.properties && sch.properties.lang && Array.isArray(sch.properties.lang.enum)) sch.properties.lang.enum = ["en", "jp", "zh", "ko", "es", "de", "it", "pt", "fr", "other"];
      RECOG_GAMES.scan = { system: LG_SYSTEM, ask: LG_ASK, schema: sch };
      const todo = S.items.filter((it) => !isRead(it.batchItemId));
      $("stop").hidden = false; let done = 0, bad = 0, row = 0, i = 0, why = "";
      st.textContent = "Reading scan 1 of " + todo.length + "…"; paint();
      const one = async () => {
        while (i < todo.length && !S.stop && run === S.run) {
          const it = todo[i++];
          let rd;
          try { rd = await readScan(b.id, it.batchItemId, go.model, go.key); } catch (e) { rd = { error: e.message }; }
          if (run !== S.run) return;
          S.reads[it.batchItemId] = rd;
          if (rd.error) { bad++; row++; why = rd.error; } else row = 0;
          done++; st.textContent = "Reading scan " + Math.min(done + 1, todo.length) + " of " + todo.length + "…";
          if (row >= FAILS_STOP || /API key|401|credit|billing/i.test(rd.error || "")) S.stop = true;
          if (done % SAVE_EVERY === 0) save();
          paintRow(it.batchItemId);
        }
      };
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, todo.length) }, one));
      if (run !== S.run) return;
      await save();
      const left = S.items.filter((it) => !isRead(it.batchItemId)).length;
      st.className = left ? "warn" : "ok";
      st.textContent = left ? "Stopped with " + left + " scan" + (left === 1 ? "" : "s") + " not read" + (why ? " (" + why + ")" : "") + ". Press Read again for the rest." : "✓ All " + S.items.length + " scans read.";
      $("read").hidden = !left; $("read").textContent = "Read " + left + " scan" + (left === 1 ? "" : "s");
    } catch (e) { st.className = "err"; st.textContent = "Stopped: " + e.message; }
    $("stop").hidden = true; S.busy = false; paint();
  };
  $("stop").onclick = () => { S.stop = true; $("stop").hidden = true; };

  /** A scan photo -> the reader's answer in the shape lgPropose takes. The photo URL is built from numbers only. */
  async function readScan(batchId, itemId, model, key) {
    const url = lgScanUrl(batchId, itemId); if (!url) throw new Error("bad scan id");
    const r = await fetch(url, { credentials: "include", referrerPolicy: "no-referrer" });   // signed in: the photo most likely needs it (2026-12-30)
    if (!r.ok) throw new Error("the scan photo didn't load (HTTP " + r.status + ")");
    const blob = await r.blob();
    if (!/^image\/jpeg/i.test(blob.type) || blob.size > 3e6) throw new Error("the scan photo isn't a JPEG");
    const img = await new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result)); f.onerror = () => rej(new Error("the scan photo couldn't be read")); f.readAsDataURL(blob); });
    const a = await recogReadOnce(img, model, key, null, "scan");
    if (!a || a.error || !a.read) return { error: (a && a.error) || "no reading" };
    const d = a.read;
    if (d.card_visible === false || !d.name) return { blank: true };   // the reader answered: nothing to read on this photo (kept, never paid for twice)
    return { finish: String(d.finish || "").slice(0, 24), name: String(d.name || "").slice(0, 120), language: String(d.language || ""), number: String(d.number || "").slice(0, 12), total: String(d.total || "").slice(0, 6),
      set: String(d.set || "").slice(0, 16), card_visible: d.card_visible !== false };
  }
  /** Every tap saves the whole batch's progress on this computer. The line under the list says so, with the time, and
   *  says in red when a save failed. Each confirmed card remembers what the sifter called it (`src`), see recheck(). */
  // the sifter's product id when it has one (a renamed product is the same card), else its name and number; "" = item not found, never compared
  const srcOf = (it) => { if (!it) return ""; const id = it.legacyId || it.legacyCatalogId; return id ? "p" + String(id).slice(0, 40) : ("n" + (it.name || "") + "|" + (it.cardNumber || "")).slice(0, 200); };
  const itemById = (id) => S.items.find((it) => Number(it.batchItemId) === Number(id));
  const saveLine = (err) => { const s = $("sst"); if (!s) return; const n = Object.values(S.picks).filter((p) => p && !p.none).length, a = Object.values(S.picks).filter((p) => p && p.none).length;
    s.className = err ? "bad" : "dim"; s.textContent = err ? "Your last change was NOT saved (" + err + "). Keep this page open and tell Claude." : (S.at ? "✓ Saved on this computer " + new Date(S.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "Nothing to save yet") + ": " + n + " confirmed" + (a ? ", " + a + " set aside" : "") + ". Every tap saves; reloading the extension keeps it."; };
  const save = async () => {
    if (!S.batch) return; const k = "lgB" + S.batch.id, bid = S.batch.id;
    // another tab saved since this page last looked (this page was busy reading): keep its cards for every scan this page did not touch
    const cur = (await get(k))[k]; if (!S.batch || S.batch.id !== bid) return;
    if (cur && cur.by && cur.by !== ME && cur.at > (S.at || 0)) for (const id in (cur.picks || {})) if (!S.keep.has(Number(id)) && !S.picks[id]) { S.picks[id] = cur.picks[id]; for (const m of ["fix", "price", "print"]) if (cur[m] && cur[m][id] != null && S[m][id] == null) S[m][id] = cur[m][id]; }
    const at = Date.now(); S.at = at; const err = await put({ [k]: { reads: S.reads, picks: S.picks, fix: S.fix, price: S.price, print: S.print, made: S.made, changed: S.changed || {}, at, by: ME } }); saveLine(err); };
  /** A card he edited in Scan & Identify after confirming it here comes back for a fresh look; every other card stays
   *  confirmed (Derek, 2027-01-02: "account for edge cases (such as if i go and edit a card myself in scan and identify)").
   *  A card confirmed before this version has no note of what the sifter called it: it is noted now and kept. */
  function recheck() {
    let changed = false; S.changed = S.changed || {};
    for (const it of S.items) { const id = it.batchItemId, p = S.picks[id]; if (!p || p.none) continue; const now = srcOf(it);
      if (!now) continue;
      if (!p.src) { p.src = now; changed = true; }
      else if (p.src !== now) { delete S.picks[id]; delete S.price[id]; delete S.print[id]; S.changed[id] = true; changed = true; } }
    return changed;
  }
  // another CardComp tab saved this batch: show its state here, so this page's next save can't undo it
  chrome.storage.onChanged && chrome.storage.onChanged.addListener((ch, area) => {
    const k = S.batch && "lgB" + S.batch.id, v = k && area === "local" && ch[k] && ch[k].newValue; if (!v || v.by === ME || !(v.at > (S.at || 0)) || S.busy) return;
    S.at = v.at; S.reads = v.reads || {}; S.picks = v.picks || {}; S.fix = v.fix || {}; S.price = v.price || {}; S.print = v.print || {}; S.made = v.made || null; S.changed = v.changed || {}; S.again = false; if (!$("findp")) paint(); saveLine("");
  });

  // ---- the review ----
  function picShow(row, owner) {
    picHide(); HOVALT = owner || null;   // the large view owns the permission: only the possible match it is showing can be clicked through it (review, 2027-01-02)
    document.querySelectorAll(".alts.up").forEach((e) => e.classList.remove("up")); if (owner && owner.parentNode) owner.parentNode.classList.add("up");   // its row's other possibilities stay in sight, so he can move along them
    const ov = el("div", "picov"); ov.id = "picov";
    const cap = el("div", "picc"); cap.append(el("b", "", row.name), el("span", "", row.sub));
    const r = el("div", "picr");
    for (const [src, label] of row.pics) { if (!src) continue; const fg = el("figure", ""), im = document.createElement("img"); im.referrerPolicy = "no-referrer"; im.alt = label; fg.append(im, el("figcaption", "", label)); r.append(fg); if (/^https:\/\/ql-api\./.test(src)) ccScanInto(im, src); else { const m = /\/product\/(\d+)_in_/.exec(src); if (m) catPic(im, Number(m[1])); else im.src = src; } }
    ov.append(cap, r); ov.classList.add("hov"); document.body.append(ov);   // shown while the mouse is on the pair (Derek, 2026-12-31: clicking was annoying); it never takes the mouse
  }
  function picHide() { const o = $("picov"); if (o) o.remove(); HOVALT = null; document.querySelectorAll(".alts.up").forEach((e) => e.classList.remove("up")); }
  let HOVALT = null;   // the possible match whose large picture is up: a click on it (and only on it) still chooses it
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") picHide(); });
  // The large pictures cover the page and let the mouse through, so while they are up a click anywhere but the pair only
  // puts them away: it can never reach a button he cannot see (review, 2026-12-31). Scrolling puts them away too.
  document.addEventListener("click", (e) => { if ($("picov") && !(e.target.closest && (e.target.closest(".lp") || (HOVALT && e.target.closest(".alt") === HOVALT)))) { picHide(); e.preventDefault(); e.stopPropagation(); } }, true);
  document.addEventListener("scroll", picHide, true);
  // a catalog picture: TCGplayer's large one, and when that address has none (2026-12-31: a choice showed a broken picture), its other size once
  function catPic(im, pid) { const a = lgProductPic(pid); im.onerror = () => { im.onerror = null; if (a) im.src = "https://product-images.tcgplayer.com/fit-in/437x437/" + Number(pid) + ".jpg"; }; im.src = a; }
  const fig = (src, label, blank) => {
    const f = el("figure", "");
    if (src) { const im = document.createElement("img"); im.referrerPolicy = "no-referrer"; im.loading = "lazy"; im.alt = label; f.append(im); if (/^https:\/\/ql-api\./.test(src)) ccScanInto(im, src); else { const m = /\/product\/(\d+)_in_/.exec(src); if (m) catPic(im, Number(m[1])); else im.src = src; } } else f.append(el("div", "blank", blank || "No match"));
    f.append(el("figcaption", "", label)); return f;
  };
  /** The scan as the page reads it: the sifter's item, with the condition he chose on the row in place of the batch's. */
  const itemOf = (it) => { const c = (S.fix[it.batchItemId] || {}).cond; return c && LG_CONDS[c] ? Object.assign({}, it, { condition: LG_CONDS[c] }) : it; };
  const stateOf = (r) => { const p = S.picks[r.id]; return p ? (p.none ? "none" : "ok") : "todo"; };

  /** The listing title of a card on the English page, from the row as it reads now (his fixes included): never a stored one. */
  const titleOf = (r, p) => p && !p.none && p.kind === "en" ? lgTitle(r.lang, r.cond, p.name, r.read) : "";
  function paint() {
    if (!S.batch) return;
    picHide(); findClose();   // the search panel never outlives the rows it was opened from
    S.rows = S.items.map((it) => lgPropose(itemOf(it), lgFixed(S.reads[it.batchItemId] || null, S.fix[it.batchItemId]), S.idx)).map((r, i) => Object.assign(r, { waiting: !S.reads[S.items[i].batchItemId] }));
    const n = { todo: 0, ok: 0, none: 0 }; S.rows.forEach((r) => { n[stateOf(r)]++; });
    // Nothing read yet: the three steps and the one button, not 27 empty rows (Derek, 2026-12-31, on first opening it: "what am i supposed to do here?")
    const fresh = !S.busy && S.rows.every((r) => r.waiting) && !n.ok && !n.none;
    $("first").hidden = !fresh; ["tiles", "tabs", "rows", "endbar"].forEach((x) => { $(x).hidden = fresh; });
    const by = {}; S.rows.forEach((r) => { if (r.lang) by[r.lang] = (by[r.lang] || 0) + 1; });
    const tile = (k, v) => { const t = el("div", "tile"); t.append(el("div", "k", k), el("div", "v", String(v))); return t; };
    $("tiles").replaceChildren(tile("Confirmed", n.ok), tile("To do", n.todo), ...Object.keys(LANG).map((k) => tile(LANG[k], by[k] || 0)));   // every language from the start: a tile never appears later and pushes the rows
    $("tabs").replaceChildren(...[["todo", "To do"], ["ok", "Confirmed"], ["none", "Set aside"]].map(([k, name]) => {
      const b = el("button", "tab" + (S.tab2 === k ? " on" : ""), name + " " + n[k]); b.onclick = () => { S.tab2 = k; S.keep = new Set(); S.sel = {}; S.anchor = 0; paint(); }; return b; }));
    const box = $("rows"); box.replaceChildren();
    for (const r of S.rows) { if (stateOf(r) !== S.tab2 && !S.keep.has(r.id)) continue; box.append(rowEl(r)); }
    if (!box.children.length) box.append(el("p", "dim", S.tab2 === "todo" ? (S.busy ? "Reading…" : "Nothing left to check.") : "None yet."));
    paintSel();
    paintJp();
    $("copy").disabled = !n.ok; $("cst").className = ""; $("cst").textContent = n.ok ? n.ok + " confirmed, in stack order." : "";
  }
  /** One scan's reading arrived: redraw that row only, so nothing else on the page moves. */
  function paintRow(id) {
    const i = S.items.findIndex((it) => it.batchItemId === id); if (i < 0) return;
    const r = Object.assign(lgPropose(itemOf(S.items[i]), lgFixed(S.reads[id] || null, S.fix[id]), S.idx), { waiting: !S.reads[id] }); S.rows[i] = r;
    picHide();
    const old = $("rows").querySelector('.lr[data-id="' + id + '"]'); if (old) old.replaceWith(rowEl(r));
    paintSel();
  }
  /** Several scans at once (Derek, 2027-01-01, on the Intake page, then "non-eng scans can also do conditon updates right?"):
   *  a tick box per row, Shift+click ticks every row on screen from the last ticked one to this one, and the bar at the bottom
   *  gives the ticked scans one condition. Same meaning as the row's own picker: the choice stays on this page (upload file and
   *  listing titles), Scan & Identify is not changed. Only rows on screen that show a condition picker can be ticked. */
  const tickable = () => [...$("rows").querySelectorAll(".lr")].filter((e) => e.querySelector(".lk")).map((e) => Number(e.dataset.id));
  function paintSel() {
    const ok = S.busy ? [] : tickable();
    Object.keys(S.sel).forEach((q) => { if (ok.indexOf(Number(q)) < 0) delete S.sel[q]; });
    if (!S.sel[S.anchor]) S.anchor = 0;   // Shift+click only ever runs from a row he can see ticked
    $("rows").querySelectorAll(".lr").forEach((e) => { const k = e.querySelector(".lk"), on = !!S.sel[e.dataset.id]; e.classList.toggle("sel", on); if (k) { k.checked = on; k.disabled = S.busy; } });
    const ids = Object.keys(S.sel), bar = $("selbar"); bar.hidden = !ids.length;
    if (!ids.length) return;
    const seqs = S.rows.filter((r) => S.sel[r.id]).map((r) => r.seq).sort((a, b) => a - b);
    $("seln").textContent = ids.length + " selected (" + (seqs.length > 1 ? "first #" + seqs[0] + ", last #" + seqs[seqs.length - 1] : "#" + seqs[0]) + "): condition";
    bar.querySelectorAll("button[data-set]").forEach((b) => { b.onclick = () => setConds(b.dataset.set); });
    $("selx").onclick = () => { S.sel = {}; S.anchor = 0; paintSel(); };
  }
  function tickRow(id, shift) {
    if (S.busy) return;
    const ok = tickable(); if (ok.indexOf(id) < 0) return;
    if (shift && S.anchor && ok.indexOf(S.anchor) >= 0 && S.anchor !== id) { const a = ok.indexOf(S.anchor), b = ok.indexOf(id); ok.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((q) => { S.sel[q] = 1; }); }
    else if (S.sel[id]) delete S.sel[id]; else S.sel[id] = 1;
    S.anchor = S.sel[id] ? id : 0; paintSel();
  }
  /** One condition for every ticked scan: the same steps as the row's own picker, once per scan, then one save and one redraw. */
  function setConds(code) {
    if (S.busy || !LG_CONDS[code]) return;
    const rows = S.rows.filter((r) => S.sel[r.id]); if (!rows.length) return;
    rows.forEach((r) => { fixOne(r, { cond: code }); S.keep.add(r.id); });
    S.sel = {}; S.anchor = 0; save(); paint();
  }
  function rowEl(r) {
    const st = stateOf(r), chosen = S.picks[r.id] && !S.picks[r.id].none ? S.picks[r.id] : null, show = chosen || r.pick;
    const row = el("div", "lr"); row.dataset.st = st; row.dataset.seq = String(r.seq); row.dataset.id = String(r.id);
    const scan = lgScanUrl(S.batch.id, r.id), pic = show ? lgProductPic(show.pid) : "";
    const pair = el("button", "lp"); pair.type = "button"; pair.setAttribute("aria-label", "Scan and match, large while the mouse is on them");
    pair.append(fig(scan, "Your scan"), fig(pic, show ? (show.kind === "jp" ? "CardComp: Japanese card" : "Sifter: English card") : "No match", r.waiting ? (S.busy ? "Reading…" : "Not read yet") : "No match"));
    const name = show ? show.name : (r.read && r.read.name ? r.read.name : "Scan " + r.seq), sub = show ? [show.set, show.num].filter(Boolean).join(" · ") : "";
    const big = () => picShow({ name, sub, pics: [[scan, "Your scan"], [pic, show && show.kind === "jp" ? "CardComp's pick (TCGplayer's picture)" : "The sifter's match (TCGplayer's picture)"]] });
    pair.onmouseenter = big; pair.onmouseleave = picHide; pair.onclick = () => ($("picov") ? picHide() : big());
    const info = el("div", "li");
    const head = el("span", "lang", "#" + r.seq + (r.lang && (r.waiting || !r.read) ? " · " + LANG[r.lang] : ""));
    const hl = el("div", "lh");   // the tick box sits beside the scan number, on rows that show a condition picker
    if (r.read && !r.waiting) { const k = document.createElement("input"); k.type = "checkbox"; k.className = "lk"; k.setAttribute("aria-label", "Select scan " + r.seq); k.disabled = S.busy; k.checked = !!S.sel[r.id];
      k.onclick = (e) => tickRow(r.id, e.shiftKey); hl.append(k); if (S.sel[r.id]) row.classList.add("sel"); }
    hl.append(head); info.append(hl, el("b", "", name));
    if (sub) info.append(el("span", "lsub", sub));
    if (chosen && chosen.hand) info.append(el("span", "lsub hand", "You found this card yourself" + (chosen.note ? ": " + chosen.note : "") + "."));
    if (r.read && !r.unread) info.append(el("span", "lsub", "Read on the scan: " + [r.read.name, [r.read.number, r.read.total].filter(Boolean).join("/"), r.read.set, r.read.finish && r.read.finish !== "unknown" ? r.read.finish : ""].filter(Boolean).join(" · ")));
    if (r.lang === "jp" && r.roca.name) info.append(el("span", "lsub", "The sifter called it: " + r.roca.name + " (English)"));
    if (r.read && !r.waiting) info.append(checkEl(r, scan));
    const title = chosen ? titleOf(r, chosen) : r.pick ? r.pick.title : "";
    if (title) info.append(el("span", "ttl", title));
    else if (chosen && chosen.kind === "en") info.append(el("span", "lflag", "No listing title yet: type the number printed on the card."));
    if (st === "todo" && S.changed && S.changed[r.id]) info.append(el("span", "lflag", "You changed this card in Scan & Identify after confirming it here: check it again."));
    // the printing is his to pick, never preselected (Derek, 2027-01-02: "reverse holofoil, holofoil, unlimited ... shadowless,
    // don't we need the ability to check those?"). Only on a card he confirmed, and only when CardComp knows more than one.
    if (st === "ok") { const ps = lgPrints(S.idx, chosen.pid), cur = S.print[r.id];
      if (ps.length > 1 || (cur != null && !ps.some((x) => lgPrintKey(x.k) === lgPrintKey(cur)))) {
        const w = el("label", "prow"), sl = el("select", "lgsel print"); sl.disabled = S.busy; sl.setAttribute("aria-label", "Printing of scan " + r.seq);
        const has = cur != null && ps.some((x) => lgPrintKey(x.k) === lgPrintKey(cur)); if (cur == null) sl.append(new Option("Which printing?", "?"));
        ps.forEach((x) => sl.append(new Option(x.k + (x.m > 0 && chosen.kind === "jp" ? " · " + usd(x.m) : ""), x.k)));   // the market price is the Japanese card's own; a Chinese / Korean copy on the English page has no such price if (cur != null && !has) sl.append(new Option(cur || "Normal", cur));
        sl.value = cur == null ? "?" : has ? ps.find((x) => lgPrintKey(x.k) === lgPrintKey(cur)).k : cur;
        sl.onchange = () => { if (sl.value === "?") return; S.print[r.id] = sl.value; delete S.price[r.id]; S.again = false; S.keep.add(r.id); save(); paint(); };
        w.append(el("span", "", "Printing"), sl); info.append(w);
        if (cur == null) info.append(el("span", "lflag", "Pick the printing of your card" + (r.read && r.read.finish && r.read.finish !== "unknown" ? " (the scan looks " + r.read.finish + ")" : "") + "."));
      } }
    if (st === "todo" && !r.waiting) r.flags.forEach((f) => info.append(el("span", "lflag", f)));
    const act = el("div", "la");
    if (st === "todo") {
      if (r.pick) { const y = el("button", "main", "Right card"); y.disabled = S.busy; y.onclick = () => choose(r, r.pick); act.append(y); }
      if (!r.waiting) { const no = el("button", "sm", r.pick || r.also.length ? "None of these" : "Set aside"); no.disabled = S.busy; no.onclick = () => choose(r, { none: true }); act.append(no); }
      if (!r.waiting) { const f = el("button", "sm find", "Find it myself"); f.disabled = S.busy; f.onclick = () => findOpen(r); act.append(f); }
    } else { act.append(el("span", st === "ok" ? "ok" : "dim", st === "ok" ? "✓ Confirmed" : "Set aside")); const u = el("button", "sm", "Undo"); u.onclick = () => choose(r, null); act.append(u); }
    row.append(pair, info, act);
    if (st === "todo" && r.also.length) {
      const alts = el("div", "alts");
      for (const c of r.also) {
        const a = el("button", "alt"); a.type = "button"; a.disabled = S.busy; const im = document.createElement("img"); im.referrerPolicy = "no-referrer"; im.loading = "lazy"; im.alt = ""; catPic(im, c.pid);
        a.append(im, el("span", "", c.name), el("span", "", c.set)); if (c.likely) a.append(el("span", "agree", "Sifter agrees")); a.append(el("span", "use", "This one")); a.onclick = () => choose(r, c);
        // Derek, 2027-01-02: "if I mouse over the possibilities, they should show up in the large format side by side with the scan"
        const big2 = () => { if (HOVALT === a && $("picov")) return; picShow({ name: c.name, sub: [c.set, c.num].filter(Boolean).join(" · "), pics: [[scan, "Your scan"], [lgProductPic(c.pid), "Possible match (TCGplayer's picture)"]] }, a); };
        const off2 = () => { if (HOVALT === a) picHide(); };
        a.onmouseenter = big2; a.onfocus = big2; a.onmouseleave = off2; a.onblur = off2;
        alts.append(a);
      }
      row.append(alts);
    }
    return row;
  }
  /** The close-ups he checks a reading against (Derek, 2026-12-31: "zoom in on the scanned card number and place it next to the
   *  numbers you recognize"): the top of his scan beside the language, the bottom beside the number, which he can retype. */
  function checkEl(r, scan) {
    const box = el("div", "chk"), strip = (cls, label) => { const w = el("div", "crop " + cls), im = document.createElement("img"); im.alt = label; im.referrerPolicy = "no-referrer"; w.append(im); ccScanInto(im, scan); return w; };
    const inp = (key, val, w, label) => { const i = el("input", "num"); i.type = "text"; i.value = val || ""; i.maxLength = key === "number" ? 12 : 6; i.size = w; i.spellcheck = false; i.autocomplete = "off"; i.setAttribute("aria-label", label + " of scan " + r.seq);
      i.disabled = S.busy; if ((S.fix[r.id] || {})[key] != null) i.classList.add("fixed"); i.onchange = () => setFix(r, { [key]: i.value }); i.onkeydown = (e) => { if (e.key === "Enter") i.blur(); }; return i; };
    // the language sits right beside the close-up of the name it is checked against (Derek, 2026-12-31: "the button for
    // confirming language should be closer to the image"), the number boxes right beside the close-up of the number
    const sel = el("select", "lgsel"); sel.setAttribute("aria-label", "Language of scan " + r.seq); sel.disabled = S.busy;
    if (!r.lang) sel.append(new Option("Language?", ""));
    for (const k of Object.keys(LANG)) sel.append(new Option(LANG[k], k));
    sel.value = r.lang || ""; if ((S.fix[r.id] || {}).lang) sel.classList.add("fixed");
    sel.onchange = () => { if (sel.value) setFix(r, { lang: sel.value }); };
    const a = el("div", "chkrow"); a.append(strip("top", "The name on your scan"), sel);
    const b = el("div", "chkrow"), nums = el("span", "nums"); nums.append(inp("number", r.read.number, 5, "Number"), el("span", "slash", "/"), inp("total", r.read.total, 3, "Total"));
    // the number is bottom left on newer cards and bottom right on older ones: both corners, zoomed in (Derek, 2026-12-31: "can zoom more into the number, although sometimes its on left side, sometimes on right side")
    const two = el("div", "crop2"); two.append(strip("bl", "Bottom left of your scan"), strip("br", "Bottom right of your scan"));
    // the condition is the sifter batch's, not read from the card: one tap changes it (it decides the listing id and the title)
    const cs = el("select", "lgsel cond"); cs.setAttribute("aria-label", "Condition of scan " + r.seq); cs.disabled = S.busy;
    if (!lgCondCode(r.cond)) cs.append(new Option("Condition?", ""));
    for (const k of Object.keys(LG_CONDS)) cs.append(new Option(k, k));
    cs.value = lgCondCode(r.cond); if ((S.fix[r.id] || {}).cond) cs.classList.add("fixed");
    cs.onchange = () => { if (!cs.value) return; if (S.sel[r.id] && Object.keys(S.sel).length > 1) setConds(cs.value); else setFix(r, { cond: cs.value }); };   // a pick on a ticked row is a pick for all the ticked rows
    nums.append(cs);
    b.append(two, nums);
    box.append(a, b); return box;
  }
  /** His correction of a reading (language, number, total): kept with the batch, the reader's own answer stays untouched. */
  function setFix(r, part) {
    if (S.busy) return;
    fixOne(r, part);
    S.keep.add(r.id); save(); paint();
  }
  function fixOne(r, part) {
    const got = S.reads[r.id], failed = !got || got.error || got.blank || !got.name;   // a failed reading holds nothing to compare with: only what he typed counts
    const raw = failed ? {} : got, f = Object.assign({}, S.fix[r.id], part);
    for (const k of ["number", "total"]) if (f[k] != null && String(f[k]).trim() === String(raw[k] || "").trim()) delete f[k];
    if (f.lang && f.lang === raw.language) delete f.lang;
    const it = S.items.find((x) => x.batchItemId === r.id);
    if (f.cond && f.cond === lgCondCode(it && it.condition)) delete f.cond;
    if (part.cond) { delete S.price[r.id]; S.again = false; }   // a typed price was for the other condition
    if (Object.keys(f).length) S.fix[r.id] = f; else delete S.fix[r.id];
    // A confirmed card on the English page keeps its card when he fixes the number or picks another listing language: only
    // its title changes. Anything else he corrects says the reading the confirmation stood on was wrong (a Japanese card's
    // number, or the language moving between Japanese / English and the listing languages), so the row goes back to To do
    // for him to confirm again. Never a confirmed card that contradicts the row (review, 2026-12-31).
    const p = S.picks[r.id], lang = lgFixed(raw, S.fix[r.id]).language;
    const reading = "lang" in part || "number" in part || "total" in part, cond = (S.fix[r.id] || {}).cond ? LG_CONDS[S.fix[r.id].cond] : String(it && it.condition || "");
    if (reading && p && !p.none && (p.kind !== "en" || !LG_TAGS[lang]) && !(failed && p.hand && !("lang" in part))) { delete S.picks[r.id]; delete S.price[r.id]; delete S.print[r.id]; S.again = false; }
    else if (p && !p.none && p.kind === "en") { const rd = lgFixed(raw, S.fix[r.id]); p.title = lgTitle(lang, cond, p.name, { number: rd.number, total: rd.total }); }
  }
  /** His tap on one scan: a card, "none", or undo. Only a card this page just proposed for this scan can be chosen. */
  function choose(r, c) {
    if (S.busy) return;
    delete S.price[r.id]; delete S.print[r.id]; S.again = false;   // a typed price or a chosen printing belonged to the card he had confirmed
    if (S.changed) delete S.changed[r.id];
    const src = srcOf(itemById(r.id));
    S.keep.add(r.id);   // the row stays where it is after his tap; it moves to its tab when he changes tabs
    if (!c) delete S.picks[r.id];
    else if (c.none) S.picks[r.id] = { none: true, at: Date.now() };
    else {
      const offered = [r.pick].concat(r.also).filter(Boolean).find((x) => x.pid === c.pid && x.kind === c.kind);
      if (!offered) return;
      S.picks[r.id] = { kind: offered.kind, pid: offered.pid, name: offered.name, set: offered.set, num: offered.num, title: titleOf(r, offered), src, at: Date.now() };
    }
    save(); paint();
  }
  // ---- Find it myself (Derek, 2027-01-02: "let me have the ability to search for the card manually using CardComp's search
  // engine, and then we can set it that way ... I want to be able to redeem this batch and not set anything aside"). A panel
  // over the page: his scan on the left, his search of CardComp's card list on the right. Nothing is filled in as the answer:
  // the box starts with the name read on the scan only as a search, and a card is set only by his click on it. The row's
  // language decides which cards are searched: Japanese cards for a Japanese scan, English cards for the languages listed on
  // the English card's page. No language, or English: no search (it says why).
  function findClose() { const o = $("findp"); if (o) o.remove(); }
  function findOpen(r) {
    if (S.busy || !S.idx) return;
    findClose(); picHide();
    const bid = S.batch.id, kind = r.lang === "jp" ? "jp" : LG_TAGS[r.lang] ? "en" : "";
    const ov = el("div", "findp"); ov.id = "findp"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-label", "Find the card for scan " + r.seq);
    const box = el("div", "findb"), left = el("div", "findl"), right = el("div", "findr");
    left.append(fig(lgScanUrl(S.batch.id, r.id), "Your scan · #" + r.seq));
    if (r.read && !r.unread) left.append(el("span", "dim", "Read on the scan: " + [r.read.name, [r.read.number, r.read.total].filter(Boolean).join("/")].filter(Boolean).join(" · ")));
    const x = el("button", "sm", "Close"); x.onclick = findClose;
    const head = el("div", "findh"); head.append(el("b", "", "Find the card for scan #" + r.seq), x);
    right.append(head);
    if (!kind) { right.append(el("p", "warn", r.lang === "en" ? "This scan is marked as an English card: it belongs in a normal intake batch, not here." : "Which language is this card? Look at your scan. It decides which cards are searched."));
      if (r.lang !== "en") {   // his own choice of language, also for a scan the reader could not read; then the search opens
        const lb = el("div", "findlang");
        for (const k of Object.keys(LANG)) { if (k === "en") continue; const b = el("button", "sm", LANG[k]); b.dataset.lang = k; b.onclick = () => { setFix(r, { lang: k }); const r2 = S.rows.find((x) => x.id === r.id); if (r2 && r2.lang === k) findOpen(r2); }; lb.append(b); }
        right.append(lb);
      } }
    else {
      const q = el("input", "findq"); q.type = "search"; q.placeholder = "Name, set or number"; q.autocomplete = "off"; q.spellcheck = false; q.setAttribute("aria-label", "Search CardComp's cards"); q.value = r.read ? lgCleanName(r.read.name || "") : "";
      const note = el("p", "dim findn"), res = el("div", "findres");
      const run = () => {
        const found = lgFind(S.idx, kind, q.value, 40), list = found.list; res.replaceChildren();
        note.textContent = (kind === "jp" ? "Searching CardComp's Japanese cards." : "Searching English cards: a " + LANG[r.lang] + " copy is listed on the English card's page.") + (q.value.trim().length < 2 ? " Type at least two letters." : !list.length ? " No card has all those words. Try fewer words, or only the number and the set." : found.near ? " No card has all those words. These have all but one: check the name and set." : list.length === 40 ? " Showing the first 40: add a word to narrow it." : "");
        for (const c of list) {
          const a = el("button", "alt"); a.type = "button"; a.dataset.pid = c.pid; const im = document.createElement("img"); im.referrerPolicy = "no-referrer"; im.loading = "lazy"; im.alt = ""; catPic(im, c.pid);
          let fails = 0; im.addEventListener("error", () => { if (++fails < 2 && lgProductPic(c.pid)) return; im.classList.add("nopic"); im.after(el("span", "nop", "No picture on TCGplayer")); });   // after both picture addresses failed: say so, never a broken-picture mark
          a.append(im, el("span", "", c.name), el("span", "", [c.set, c.num].filter(Boolean).join(" · "))); if (c.note) a.append(el("span", "", c.note)); a.append(el("span", "use", "This one"));
          a.onclick = () => { findClose(); chooseFound(r.id, bid, c); }; res.append(a);
        }
      };
      q.oninput = run; right.append(q, note, res); run(); setTimeout(() => { q.focus(); q.select(); }, 0);
    }
    box.append(left, right); ov.append(box); ov.addEventListener("mousedown", (e) => { if (e.target === ov) findClose(); });
    document.body.append(ov);
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") findClose(); });
  /** His own find becomes the row's card. Only a card of CardComp's list, of the kind the row's language allows. */
  function chooseFound(id, bid, c) {
    const r = S.batch && S.batch.id === bid ? S.rows.find((x) => x.id === id) : null;   // the row as it reads now, never the one the panel was opened with
    if (S.busy || !S.idx || !c || !r || r.waiting || stateOf(r) !== "todo") return;
    const kind = r.lang === "jp" ? "jp" : LG_TAGS[r.lang] ? "en" : "";
    if (!kind || c.kind !== kind || !(kind === "jp" ? S.idx.jpPid.has(String(c.pid)) : S.idx.enSet.has(String(c.pid)))) return;
    delete S.price[r.id]; delete S.print[r.id]; S.again = false; S.keep.add(r.id); if (S.changed) delete S.changed[r.id];
    const card = { kind, pid: String(c.pid), name: String(c.name), set: String(c.set), num: String(c.num) };
    S.picks[r.id] = Object.assign(card, { title: titleOf(r, card), hand: true, src: srcOf(itemById(r.id)), at: Date.now() }, c.note ? { note: String(c.note).slice(0, 120) } : {});
    save(); paint();
  }
  // ---- the Japanese upload file (Derek, 2026-12-31: "listing japanese cards is easy its an upload csv file since tcgp has a
  // sku for pokemon japan"). Reads only: TCGplayer's listing ids and market prices, and his price plan from the private repo.
  // Nothing here writes to TCGplayer: the page makes a file, he imports it and moves it to Live himself. ----
  const DATA = "https://api.github.com/repos/pm-derek/cardcomp-data/contents/", usd = (x) => "$" + Number(x).toFixed(2);
  const jpRows = () => S.rows.filter((r) => { const p = S.picks[r.id]; return p && !p.none && p.kind === "jp"; });
  async function priv(path) {
    const t = (await get(["ghToken"])).ghToken; if (!t) throw new Error("no GitHub key saved on the Home page");
    const r = await fetch(DATA + path + "?ref=main", { cache: "no-store", headers: { Authorization: "Bearer " + t, Accept: "application/vnd.github.raw" } });
    if (!r.ok) throw new Error("GitHub answered " + r.status); return r.json();
  }
  /** One confirmed Japanese card as the table shows it: its listing id, market and the price that would go in the file. */
  function jpLine(r) {
    const p = S.picks[r.id], code = lgCondCode(r.cond), J = S.jp, out = { r, p, code, m: 0, pre: null, note: "", warn: false };
    if (!J) return out;
    let list = (J.skus[String(p.pid)] || []).filter((x) => x.c === code);
    out.prints = [...new Set(list.map((x) => x.p || ""))];
    const want = S.print[r.id]; out.mine = out.prints.find((x) => want != null && lgPrintKey(x) === lgPrintKey(want));
    if (out.prints.length > 1) list = list.filter((x) => out.mine !== undefined && (x.p || "") === out.mine); else out.print = out.prints[0] || "";
    if (want != null && out.mine === undefined) list = [];   // his printing is not the one TCGplayer lists: no price of another printing on this line
    if (want == null && lgPrints(S.idx, p.pid).length > 1) list = [];   // the row still asks for the printing
    if (list.length === 1) {
      const x = list[0]; out.m = Number(x.m) || 0;
      const mine = J.pc && J.pc[x.s];
      if (mine && mine[0] > 0 && mine[1] > 0) { out.pre = mine[1]; out.note = "You already list " + mine[0] + " at " + usd(mine[1]) + ". The import sets one price for all of them."; if (out.m && J.K && mine[1] < out.m * J.K.old - 0.005) { out.warn = true; out.note += " That is under your floor."; } }
      else if (J.planWhy) out.note = "No plan price: " + J.planWhy + ". Type a price.";
      else { const q = lgPlanPrice(out.m, code, p.set, J.start, J.K); if (q.why) out.note = "No plan price: " + q.why + ". Type a price."; else { out.pre = q.price; out.note = q.by === "plan" ? "From your price plan" + (q.check ? ". Over " + usd(J.start.to) + ": check it." : "") : "Market price. Too cheap for the plan."; out.warn = !!q.check; } }
    }
    return out;
  }
  const jpPrice = (L) => { const t = S.price[L.r.id]; return t > 0 ? t : L.pre; };
  function jpBuild() {
    const lines = jpRows().map(jpLine), prices = {}; lines.forEach((L) => { const v = jpPrice(L); if (v > 0) prices[L.r.id] = v; });
    return { lines, file: S.jp ? lgJpFile(S.rows, S.picks, S.jp.skus, prices, S.idx, S.print) : null };
  }
  function paintJp() {
    const rows = jpRows(), box = $("jp"); box.hidden = !rows.length || $("endbar").hidden; if (box.hidden) return;
    $("jpget").disabled = S.busy || S.jpBusy; $("jpget").textContent = S.jp ? "Read ids and prices again" : "Get TCGplayer ids and prices"; $("jpget").className = S.jp ? "sm" : "main";
    if (!S.jp && !S.jpBusy && !$("jst").textContent) $("jst").textContent = rows.length + " confirmed Japanese card" + (rows.length === 1 ? "" : "s") + ".";
    const tb = $("jptab").tBodies[0]; tb.replaceChildren(); $("jptab").hidden = !S.jp; $("jpbar").hidden = !S.jp; $("jponce").hidden = !S.jp;
    const made = S.made; $("jpmade").hidden = !made;
    if (made) $("jpmade").textContent = "You already made this batch's file on " + when(made.at) + " (" + made.cards + " cards, " + made.copies + " copies). If you imported it, do not import another one: every copy would be listed twice.";
    if (!S.jp) return;
    const { lines, file } = jpBuild(), outBy = new Map(file.out.map((o) => [o.seq, o.why]));
    for (const L of lines) {
      const tr = document.createElement("tr"), td = (t, c) => { const d = el("td", c || "", t); tr.append(d); return d; }, why = outBy.get(L.r.seq);
      td("#" + L.r.seq, "n"); const c = td(""); c.append(el("b", "", L.p.name), el("span", "lsub", [L.p.set, L.p.num].filter(Boolean).join(" · ")));
      const cc = td(L.code ? LG_CONDS[L.code] : "Not chosen");
      if (L.prints.length > 1) { const ps = el("select", "lgsel print"); ps.setAttribute("aria-label", "Printing of scan " + L.r.seq); if (L.mine === undefined) ps.append(new Option("Which printing?", "?")); L.prints.forEach((x) => ps.append(new Option(x || "Normal", x))); ps.value = L.mine === undefined ? "?" : L.mine;
        ps.onchange = () => { if (ps.value === "?") return; S.print[L.r.id] = ps.value || "Normal"; delete S.price[L.r.id]; S.again = false; save(); paintJp(); }; cc.append(ps); }
      else if (L.print) cc.append(el("span", "lsub", L.print));
      td(L.m ? usd(L.m) : "none", "n");
      const pc = td("", "n"), i = el("input", "num price"); i.type = "text"; i.inputMode = "decimal"; i.size = 7; i.maxLength = 9; i.autocomplete = "off"; i.setAttribute("aria-label", "Your price for scan " + L.r.seq);
      const v = jpPrice(L); i.value = v > 0 ? Number(v).toFixed(2) : ""; if (S.price[L.r.id] > 0) i.classList.add("fixed");
      i.onchange = () => { const x = Math.round(parseFloat(String(i.value).replace(/[$,\s]/g, "")) * 100) / 100; if (x >= 0.01 && x <= 100000 && x !== L.pre) S.price[L.r.id] = x; else delete S.price[L.r.id]; S.again = false; save(); paintJp(); };
      i.onkeydown = (e) => { if (e.key === "Enter") i.blur(); }; pc.append(i);
      const note = td(why ? "Left out: " + why + "." : L.note, why || L.warn ? "lflag" : "dim"); if (why && L.note && !/price/.test(why)) note.append(el("span", "dim", " " + L.note));
      if (why) tr.className = "out"; tb.append(tr);
    }
    const n = file.cards, left = file.out.length;
    $("jpdl").disabled = !n || S.busy; $("jpdl").textContent = made ? (S.again ? "Yes, make the file again" : "Make the file again") : "Download the upload file"; $("jpdl").className = made ? "sm" : "main";
    $("jdst").className = left ? "warn" : ""; $("jdst").textContent = (n ? n + " card" + (n === 1 ? "" : "s") + ", " + file.copies + " cop" + (file.copies === 1 ? "y" : "ies") + " in the file." : "Nothing to put in the file yet.") + (left ? " " + left + " left out, see the notes." : "");
  }
  $("jpget").onclick = async () => {
    if (S.busy || S.jpBusy || !S.batch) return;
    const run = S.run, pids = [...new Set(jpRows().map((r) => String(S.picks[r.id].pid)))], st = $("jst"); if (!pids.length) return;
    S.jpBusy = true; S.again = false; st.className = ""; st.textContent = "Reading TCGplayer's ids and market prices for " + pids.length + " card" + (pids.length === 1 ? "" : "s") + "…"; paintJp();
    try {
      const a = await new Promise((res) => chrome.runtime.sendMessage({ type: "cardcomp-tcg-skus", pids, market: true }, (x) => res(chrome.runtime.lastError ? null : x)));
      if (run !== S.run) { S.jpBusy = false; return; }
      if (!a || !a.ok || !a.skus || !Object.keys(a.skus).length) throw new Error("TCGplayer gave no listing ids" + (a && a.errs && a.errs[0] ? " (" + String(a.errs[0]).slice(0, 80) + ")" : "") + ". Open tcgplayer.com in a tab and try again.");
      const J = { skus: a.skus, start: null, K: null, pc: null, planWhy: "" };
      try { const [start, K, pc] = await Promise.all([priv("price-curve/start.json"), priv("price-curve/console.json"), priv("pricecheck.json")]);
        J.start = start; J.K = K; J.pc = {}; for (const row of (pc && pc.rows) || []) J.pc[String(row[0])] = [Number(row[1]) || 0, Number(row[2]) || 0];
      } catch (e) { J.planWhy = "your price plan couldn't be read (" + e.message + ")"; }
      if (run !== S.run) { S.jpBusy = false; return; }
      S.jp = J; st.className = J.planWhy ? "warn" : "ok"; st.textContent = J.planWhy ? "Ids read. Prices are blank: " + J.planWhy + "." : "✓ Ids and prices read. Check each price, then download.";
    } catch (e) { st.className = "err"; st.textContent = "Stopped: " + e.message; }
    S.jpBusy = false; paintJp();
  };
  $("jpdl").onclick = async () => {
    if (S.busy || !S.jp || !S.batch) return;
    if (S.made && !S.again) { S.again = true; paintJp(); $("jdst").className = "warn"; $("jdst").textContent = "Only if the first file was never imported. Press again to make it."; return; }
    const { file } = jpBuild(); if (!file || !file.cards) return;
    const a = document.createElement("a"), url = URL.createObjectURL(new Blob([file.csv], { type: "text/csv" }));
    a.href = url; a.download = "japanese-upload-" + String(S.batch.name || S.batch.id).replace(/[^a-z0-9]+/gi, "-").slice(0, 40) + "-" + new Date().toISOString().slice(0, 10) + ".csv"; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    S.made = { at: new Date().toISOString(), cards: file.cards, copies: file.copies }; S.again = false; await save(); paintJp();
    $("jdst").className = "ok"; $("jdst").textContent = "✓ File made: " + file.cards + " cards, " + file.copies + " copies. Import it once.";
  };

  $("copy").onclick = async () => {
    const fresh = {}; for (const r of S.rows) { const p = S.picks[r.id]; if (p) fresh[r.id] = Object.assign({}, p, { title: titleOf(r, p) }); }   // titles as the rows show them now, also for cards confirmed by an older version
    const text = lgList(S.rows, fresh, S.print);
    try { await navigator.clipboard.writeText(text); $("cst").className = "ok"; $("cst").textContent = "✓ Copied " + (text.split("\n").length - 1) + " cards. Paste into a sheet."; }
    catch (_) { $("cst").className = "err"; $("cst").textContent = "Couldn't copy. Click the page once and press it again."; }
  };
})();

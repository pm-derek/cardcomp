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
  const put = (o) => new Promise((res) => chrome.storage.local.set(o, () => res()));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const when = (iso) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const LANG = LG_LANGS;
  let S = { tab: null, batch: null, items: [], rows: [], reads: {}, picks: {}, fix: {}, idx: null, busy: false, stop: false, tab2: "todo", run: 0, keep: new Set(), go: null };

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

  const isRead = (id) => { const r = S.reads[id]; return !!(r && (r.name || r.blank)); };
  /** Tap on a batch: reads its list of scans (free) and shows what is saved. Reading the photos is a second tap. */
  async function openBatch(b) {
    if (S.busy) { $("lst").className = "warn"; $("lst").textContent = "Still working on batch " + (S.batch ? S.batch.name : "") + ". Press Stop reading first."; return; }
    S.busy = true; S.stop = false; S.batch = b; S.rows = []; S.items = []; S.keep = new Set(); S.go = null; ++S.run;
    $("work").hidden = false; $("bname").textContent = "Batch " + b.name; $("rows").replaceChildren(); $("tiles").replaceChildren(); $("tabs").replaceChildren(); $("read").hidden = true;
    const st = $("rst"); st.className = ""; st.textContent = "Reading the batch…";
    try {
      const s = await get(["recogKey", "recogModel", "lgB" + b.id]);
      if (!s.recogKey) throw new Error("no card reader key saved. Add it on the Home page, under the card reader.");
      const saved = s["lgB" + b.id] || {}; S.reads = saved.reads || {}; S.picks = saved.picks || {}; S.fix = saved.fix || {};
      S.items = await allItems(b.id);
      if (!S.items.length) throw new Error("this batch has no scans");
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
      if (sch.properties && sch.properties.lang && Array.isArray(sch.properties.lang.enum)) sch.properties.lang.enum = ["en", "jp", "zh", "ko", "es", "de", "other"];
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
  const save = () => S.batch ? put({ ["lgB" + S.batch.id]: { reads: S.reads, picks: S.picks, fix: S.fix, at: Date.now() } }) : Promise.resolve();

  // ---- the review ----
  function picShow(row) {
    picHide();
    const ov = el("div", "picov"); ov.id = "picov";
    const cap = el("div", "picc"); cap.append(el("b", "", row.name), el("span", "", row.sub));
    const r = el("div", "picr");
    for (const [src, label] of row.pics) { if (!src) continue; const fg = el("figure", ""), im = document.createElement("img"); im.referrerPolicy = "no-referrer"; im.alt = label; fg.append(im, el("figcaption", "", label)); r.append(fg); if (/^https:\/\/ql-api\./.test(src)) ccScanInto(im, src); else { const m = /\/product\/(\d+)_in_/.exec(src); if (m) catPic(im, Number(m[1])); else im.src = src; } }
    ov.append(cap, r); ov.classList.add("hov"); document.body.append(ov);   // shown while the mouse is on the pair (Derek, 2026-12-31: clicking was annoying); it never takes the mouse
  }
  function picHide() { const o = $("picov"); if (o) o.remove(); }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") picHide(); });
  // The large pictures cover the page and let the mouse through, so while they are up a click anywhere but the pair only
  // puts them away: it can never reach a button he cannot see (review, 2026-12-31). Scrolling puts them away too.
  document.addEventListener("click", (e) => { if ($("picov") && !(e.target.closest && e.target.closest(".lp"))) { picHide(); e.preventDefault(); e.stopPropagation(); } }, true);
  document.addEventListener("scroll", picHide, true);
  // a catalog picture: TCGplayer's large one, and when that address has none (2026-12-31: a choice showed a broken picture), its other size once
  function catPic(im, pid) { const a = lgProductPic(pid); im.onerror = () => { im.onerror = null; if (a) im.src = "https://product-images.tcgplayer.com/fit-in/437x437/" + Number(pid) + ".jpg"; }; im.src = a; }
  const fig = (src, label, blank) => {
    const f = el("figure", "");
    if (src) { const im = document.createElement("img"); im.referrerPolicy = "no-referrer"; im.loading = "lazy"; im.alt = label; f.append(im); if (/^https:\/\/ql-api\./.test(src)) ccScanInto(im, src); else { const m = /\/product\/(\d+)_in_/.exec(src); if (m) catPic(im, Number(m[1])); else im.src = src; } } else f.append(el("div", "blank", blank || "No match"));
    f.append(el("figcaption", "", label)); return f;
  };
  const stateOf = (r) => { const p = S.picks[r.id]; return p ? (p.none ? "none" : "ok") : "todo"; };

  /** The listing title of a card on the English page, from the row as it reads now (his fixes included): never a stored one. */
  const titleOf = (r, p) => p && !p.none && p.kind === "en" ? lgTitle(r.lang, r.cond, p.name, r.read) : "";
  function paint() {
    if (!S.batch) return;
    picHide();
    S.rows = S.items.map((it) => lgPropose(it, lgFixed(S.reads[it.batchItemId] || null, S.fix[it.batchItemId]), S.idx)).map((r, i) => Object.assign(r, { waiting: !S.reads[S.items[i].batchItemId] }));
    const n = { todo: 0, ok: 0, none: 0 }; S.rows.forEach((r) => { n[stateOf(r)]++; });
    // Nothing read yet: the three steps and the one button, not 27 empty rows (Derek, 2026-12-31, on first opening it: "what am i supposed to do here?")
    const fresh = !S.busy && S.rows.every((r) => r.waiting) && !n.ok && !n.none;
    $("first").hidden = !fresh; ["tiles", "tabs", "rows", "endbar"].forEach((x) => { $(x).hidden = fresh; });
    const by = {}; S.rows.forEach((r) => { if (r.lang) by[r.lang] = (by[r.lang] || 0) + 1; });
    const tile = (k, v) => { const t = el("div", "tile"); t.append(el("div", "k", k), el("div", "v", String(v))); return t; };
    $("tiles").replaceChildren(tile("Confirmed", n.ok), tile("To do", n.todo), ...Object.keys(LANG).map((k) => tile(LANG[k], by[k] || 0)));   // every language from the start: a tile never appears later and pushes the rows
    $("tabs").replaceChildren(...[["todo", "To do"], ["ok", "Confirmed"], ["none", "Set aside"]].map(([k, name]) => {
      const b = el("button", "tab" + (S.tab2 === k ? " on" : ""), name + " " + n[k]); b.onclick = () => { S.tab2 = k; S.keep = new Set(); paint(); }; return b; }));
    const box = $("rows"); box.replaceChildren();
    for (const r of S.rows) { if (stateOf(r) !== S.tab2 && !S.keep.has(r.id)) continue; box.append(rowEl(r)); }
    if (!box.children.length) box.append(el("p", "dim", S.tab2 === "todo" ? (S.busy ? "Reading…" : "Nothing left to check.") : "None yet."));
    $("copy").disabled = !n.ok; $("cst").className = ""; $("cst").textContent = n.ok ? n.ok + " confirmed, in stack order." : "";
  }
  /** One scan's reading arrived: redraw that row only, so nothing else on the page moves. */
  function paintRow(id) {
    const i = S.items.findIndex((it) => it.batchItemId === id); if (i < 0) return;
    const r = Object.assign(lgPropose(S.items[i], lgFixed(S.reads[id] || null, S.fix[id]), S.idx), { waiting: !S.reads[id] }); S.rows[i] = r;
    picHide();
    const old = $("rows").querySelector('.lr[data-id="' + id + '"]'); if (old) old.replaceWith(rowEl(r));
  }
  function rowEl(r) {
    const st = stateOf(r), chosen = S.picks[r.id] && !S.picks[r.id].none ? S.picks[r.id] : null, show = chosen || r.pick;
    const row = el("div", "lr"); row.dataset.st = st; row.dataset.seq = String(r.seq); row.dataset.id = String(r.id);
    const scan = lgScanUrl(S.batch.id, r.id), pic = show ? lgProductPic(show.pid) : "";
    const pair = el("button", "lp"); pair.type = "button"; pair.setAttribute("aria-label", "Scan and match, large while the mouse is on them");
    pair.append(fig(scan, "Your scan"), fig(pic, show ? (show.kind === "jp" ? "CardComp: Japanese card" : "Sifter: English card") : "No match", r.waiting ? (S.busy ? "Reading…" : "Not read yet") : "No match"));
    const name = show ? show.name : (r.read ? r.read.name : "Scan " + r.seq), sub = show ? [show.set, show.num].filter(Boolean).join(" · ") : "";
    const big = () => picShow({ name, sub, pics: [[scan, "Your scan"], [pic, show && show.kind === "jp" ? "CardComp's pick (TCGplayer's picture)" : "The sifter's match (TCGplayer's picture)"]] });
    pair.onmouseenter = big; pair.onmouseleave = picHide; pair.onclick = () => ($("picov") ? picHide() : big());
    const info = el("div", "li");
    const head = el("span", "lang", "#" + r.seq + (r.lang && (r.waiting || !r.read) ? " · " + LANG[r.lang] : ""));
    info.append(head, el("b", "", name));
    if (sub) info.append(el("span", "lsub", sub));
    if (r.read) info.append(el("span", "lsub", "Read on the scan: " + [r.read.name, [r.read.number, r.read.total].filter(Boolean).join("/"), r.read.set, r.read.finish && r.read.finish !== "unknown" ? r.read.finish : ""].filter(Boolean).join(" · ")));
    if (r.lang === "jp" && r.roca.name) info.append(el("span", "lsub", "The sifter called it: " + r.roca.name + " (English)"));
    if (r.read && !r.waiting) info.append(checkEl(r, scan));
    const title = chosen ? titleOf(r, chosen) : r.pick ? r.pick.title : "";
    if (title) info.append(el("span", "ttl", title));
    else if (chosen && chosen.kind === "en") info.append(el("span", "lflag", "No listing title yet: type the number printed on the card."));
    if (st === "todo" && !r.waiting) r.flags.forEach((f) => info.append(el("span", "lflag", f)));
    const act = el("div", "la");
    if (st === "todo") {
      if (r.pick) { const y = el("button", "main", "Right card"); y.disabled = S.busy; y.onclick = () => choose(r, r.pick); act.append(y); }
      if (!r.waiting) { const no = el("button", "sm", r.pick || r.also.length ? "None of these" : "Set aside"); no.disabled = S.busy; no.onclick = () => choose(r, { none: true }); act.append(no); }
    } else { act.append(el("span", st === "ok" ? "ok" : "dim", st === "ok" ? "✓ Confirmed" : "Set aside")); const u = el("button", "sm", "Undo"); u.onclick = () => choose(r, null); act.append(u); }
    row.append(pair, info, act);
    if (st === "todo" && r.also.length) {
      const alts = el("div", "alts");
      for (const c of r.also) {
        const a = el("button", "alt"); a.type = "button"; a.disabled = S.busy; const im = document.createElement("img"); im.referrerPolicy = "no-referrer"; im.loading = "lazy"; im.alt = ""; catPic(im, c.pid);
        a.append(im, el("span", "", c.name), el("span", "", c.set)); if (c.likely) a.append(el("span", "agree", "Sifter agrees")); a.append(el("span", "use", "This one")); a.onclick = () => choose(r, c); alts.append(a);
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
    b.append(two, nums);
    box.append(a, b); return box;
  }
  /** His correction of a reading (language, number, total): kept with the batch, the reader's own answer stays untouched. */
  function setFix(r, part) {
    if (S.busy) return;
    const raw = S.reads[r.id] || {}, f = Object.assign({}, S.fix[r.id], part);
    for (const k of ["number", "total"]) if (f[k] != null && String(f[k]).trim() === String(raw[k] || "").trim()) delete f[k];
    if (f.lang && f.lang === raw.language) delete f.lang;
    if (Object.keys(f).length) S.fix[r.id] = f; else delete S.fix[r.id];
    // A confirmed card on the English page keeps its card when he fixes the number or picks another listing language: only
    // its title changes. Anything else he corrects says the reading the confirmation stood on was wrong (a Japanese card's
    // number, or the language moving between Japanese / English and the listing languages), so the row goes back to To do
    // for him to confirm again. Never a confirmed card that contradicts the row (review, 2026-12-31).
    const p = S.picks[r.id], lang = lgFixed(raw, S.fix[r.id]).language;
    if (p && !p.none && (p.kind !== "en" || !LG_TAGS[lang])) delete S.picks[r.id];
    else if (p && !p.none) { const rd = lgFixed(raw, S.fix[r.id]); p.title = lgTitle(lang, r.cond, p.name, { number: rd.number, total: rd.total }); }
    S.keep.add(r.id); save(); paint();
  }
  /** His tap on one scan: a card, "none", or undo. Only a card this page just proposed for this scan can be chosen. */
  function choose(r, c) {
    if (S.busy) return;
    S.keep.add(r.id);   // the row stays where it is after his tap; it moves to its tab when he changes tabs
    if (!c) delete S.picks[r.id];
    else if (c.none) S.picks[r.id] = { none: true, at: Date.now() };
    else {
      const offered = [r.pick].concat(r.also).filter(Boolean).find((x) => x.pid === c.pid && x.kind === c.kind);
      if (!offered) return;
      S.picks[r.id] = { kind: offered.kind, pid: offered.pid, name: offered.name, set: offered.set, num: offered.num, title: titleOf(r, offered), at: Date.now() };
    }
    save(); paint();
  }
  $("copy").onclick = async () => {
    const fresh = {}; for (const r of S.rows) { const p = S.picks[r.id]; if (p) fresh[r.id] = Object.assign({}, p, { title: titleOf(r, p) }); }   // titles as the rows show them now, also for cards confirmed by an older version
    const text = lgList(S.rows, fresh);
    try { await navigator.clipboard.writeText(text); $("cst").className = "ok"; $("cst").textContent = "✓ Copied " + (text.split("\n").length - 1) + " cards. Paste into a sheet."; }
    catch (_) { $("cst").className = "err"; $("cst").textContent = "Couldn't copy. Click the page once and press it again."; }
  };
})();

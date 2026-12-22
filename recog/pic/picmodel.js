// CardComp auto-recognition: picture fingerprints (RECOG experiment; `node scripts/strip-recog.js` removes this folder).
// A small vision model (card.onnx, MobileNetV3-small trained on card photos and on Derek's own scan pictures) turns the
// card in the frame into 256 numbers; fp.bin holds the same 256 numbers for every catalog card's TCGplayer photo
// (fp.json: product ids, in order). The closest stored fingerprint among the candidates the reading named is the pick.
// It replaces imgmatch.js's pixel comparison on the phone when it is loaded and every candidate has a fingerprint;
// anything else (no model, no box, a card newer than fp.bin) falls back to imgmatch.js, so a scan never waits on it.
// Runs with onnxruntime-web (ort.wasm.min.js + ort-wasm-simd-threaded.*, vendored here, one thread, no network).
(function (root) {
  const W = 160, H = 224, PM = { ready: false, err: "", loading: null, n: 0, built: "" };
  let sess = null, VEC = null, D = 256, AT = new Map(), NONE = new Set();   // product id -> row in VEC; products TCGplayer has no photo of
  // verdict thresholds, tuned on held-out phone scans (project notes 2026-12-22): see CLAUDE.md "Picture fingerprints"
  PM.opt = { minS: 0.45, gap: 0.15, same: 0.86 };
  const script = (src) => new Promise((res, rej) => { const s = document.createElement("script"); s.src = src; s.onload = res; s.onerror = () => rej(new Error("could not load " + src)); document.head.appendChild(s); });
  PM.load = function (base) {
    if (PM.loading) return PM.loading;
    base = base || "recog/pic/";
    PM.loading = (async () => {
      const t0 = Date.now();
      if (typeof root.ort === "undefined") await script(base + "ort.wasm.min.js");
      const ort = root.ort; ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = new URL(base, location.href).href;
      const [meta, vec, onnx] = await Promise.all([
        fetch(base + "fp.json").then((r) => { if (!r.ok) throw new Error("fp.json " + r.status); return r.json(); }),
        fetch(base + "fp.bin").then((r) => { if (!r.ok) throw new Error("fp.bin " + r.status); return r.arrayBuffer(); }),
        fetch(base + "card.onnx").then((r) => { if (!r.ok) throw new Error("card.onnx " + r.status); return r.arrayBuffer(); })]);
      D = meta.d; VEC = new Int8Array(vec);
      if (!Array.isArray(meta.pids) || VEC.length !== meta.pids.length * D) throw new Error("fingerprint file does not fit its list");
      AT = new Map(meta.pids.map((p, i) => [String(p), i])); NONE = new Set((meta.none || []).map(String)); PM.n = meta.pids.length; PM.built = meta.built || "";
      restoreExtra();
      sess = await ort.InferenceSession.create(onnx, { executionProviders: ["wasm"] });
      await run(new Float32Array(3 * H * W));   // first run compiles; keep it off the first scan
      PM.ready = true; PM.loadMs = Date.now() - t0;
      return true;
    })().catch((e) => { PM.err = String(e && e.message || e); PM.ready = false; return false; });
    return PM.loading;
  };
  async function run(chw) {
    const out = await sess.run({ x: new root.ort.Tensor("float32", chw, [1, 3, H, W]) });
    return out.e.data;
  }
  // A card newer than fp.bin: its fingerprint is worked out here from its TCGplayer photo (one model run) and kept in
  // localStorage (cardcomp_fp_extra, newest 400), so a new printing of a popular name does not send every scan of that
  // name back to the old matcher. Rows after the file's own live in EXTRA.
  let EXTRA = new Int8Array(0), NEXTRA = 0, LEARNED = {};
  const b64 = (u8) => { let t = ""; for (let i = 0; i < u8.length; i++) t += String.fromCharCode(u8[i]); return btoa(t); };
  const row = (r) => (r < PM.n ? VEC.subarray(r * D, r * D + D) : EXTRA.subarray((r - PM.n) * D, (r - PM.n) * D + D));
  function addExtra(pid, i8) {
    if (AT.has(pid)) return;
    if ((NEXTRA + 1) * D > EXTRA.length) { const n = new Int8Array(Math.max(64, NEXTRA * 2) * D); n.set(EXTRA.subarray(0, NEXTRA * D)); EXTRA = n; }
    EXTRA.set(i8, NEXTRA * D); AT.set(pid, PM.n + NEXTRA); NEXTRA++;
  }
  function restoreExtra() {
    try { const j = JSON.parse(localStorage.getItem("cardcomp_fp_extra") || "{}"); if (j.built !== PM.built) return;
      for (const [pid, t] of Object.entries(j.fp || {})) { const b = atob(t); if (b.length !== D) continue; const a = new Int8Array(D); for (let i = 0; i < D; i++) a[i] = (b.charCodeAt(i) << 24) >> 24; addExtra(pid, a); LEARNED[pid] = t; }
    } catch (_) {}
  }
  function saveExtra() {
    try { const keys = Object.keys(LEARNED).slice(-400), fp = {}; for (const k of keys) fp[k] = LEARNED[k];
      localStorage.setItem("cardcomp_fp_extra", JSON.stringify({ built: PM.built, fp })); } catch (_) {}
  }
  // src: an ImageBitmap / canvas of the whole product photo; null = no photo came back
  PM.learn = async function (pid, src) {
    pid = String(pid); if (!PM.ready || !pid || AT.has(pid) || NONE.has(pid)) return;
    if (!src) { NONE.add(pid); return; }   // no photo came back: skipped for this session only (it may be a failed download)
    const q = await run(PM.crop(src, [0, 0, 1000, 1000], 0)), a = new Int8Array(D);
    for (let i = 0; i < D; i++) a[i] = Math.max(-127, Math.min(127, Math.round(q[i] * 127)));
    addExtra(pid, a); LEARNED[pid] = b64(new Uint8Array(a.buffer)); saveExtra();
  };
  PM.has = (pid) => AT.has(String(pid));
  PM.known = (pid) => AT.has(String(pid)) || NONE.has(String(pid));   // has a fingerprint, or is known to have no photo (skipped, as imgmatch.js skips it)
  const pidOf = (c) => c.pid ? String(c.pid) : ((/\/product\/(\d+)_/.exec(c.u || "") || [])[1] || "");
  PM.pidOf = pidOf;
  // The card inside the box (thousandths of the frame, as the reading gives it) plus 6%, as the model's 160 x 224 input.
  PM.crop = function (bmp, box, margin) {
    if (!Array.isArray(box) || box.length !== 4) return null;
    const v = box.map((x) => Math.max(0, Math.min(1000, +x || 0)));
    if (v[2] - v[0] < 30 || v[3] - v[1] < 30) return null;
    const mg = margin == null ? 0.06 : margin, mx = (v[2] - v[0]) * mg, my = (v[3] - v[1]) * mg, l = Math.max(0, v[0] - mx), t = Math.max(0, v[1] - my), r = Math.min(1000, v[2] + mx), b = Math.min(1000, v[3] + my);
    const bw = bmp.width, bh = bmp.height, cv = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(W, H) : Object.assign(document.createElement("canvas"), { width: W, height: H });
    const g = cv.getContext("2d", { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high";
    g.drawImage(bmp, l / 1000 * bw, t / 1000 * bh, (r - l) / 1000 * bw, (b - t) / 1000 * bh, 0, 0, W, H);
    const px = g.getImageData(0, 0, W, H).data, n = W * H, chw = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) { chw[i] = px[i * 4] / 255; chw[n + i] = px[i * 4 + 1] / 255; chw[2 * n + i] = px[i * 4 + 2] / 255; }
    return chw;
  };
  const dotQ = (q, r) => { let s = 0; const v = row(r); for (let i = 0; i < D; i++) s += q[i] * v[i]; return s / 127; };
  const dotRR = (a, b) => { let s = 0, na = 0, nb = 0; const va = row(a), vb = row(b); for (let i = 0; i < D; i++) { const x = va[i], y = vb[i]; s += x * y; na += x * x; nb += y * y; } return s / (Math.sqrt(na * nb) || 1); };
  // Rank candidates [{id, pid | u}] by likeness to the card in the box. null when it cannot answer for all of them
  // (the caller then uses imgmatch.js). Same shape as IM.match + IM.verdict: { ranked: [{id, s}], v: {top, s, group, next, ns, sure} }.
  PM.rank = async function (bmp, box, cands, opt) {
    if (!PM.ready) return null;
    opt = Object.assign({}, PM.opt, opt || {});
    const rows = []; for (const c of cands) { const p = pidOf(c), r = AT.get(p); if (r == null) { if (NONE.has(p)) continue; return null; } rows.push({ id: c.id, r }); }
    if (!rows.length) return null;
    const chw = PM.crop(bmp, box); if (!chw) return null;
    const q = await run(chw);
    // one photo under 3+ ids is TCGplayer's "image coming soon": those say nothing
    for (const x of rows) x.dup = rows.filter((y) => y === x || (y.r !== x.r && dotRR(x.r, y.r) > 0.995)).length;
    const use = rows.filter((x) => x.dup < 3); if (!use.length) return null;
    const ranked = use.map((x) => ({ id: x.id, s: +dotQ(q, x.r).toFixed(4), r: x.r })).sort((a, b) => b.s - a.s);
    const top = ranked[0], group = [], rest = [];
    for (const x of ranked) (x === top || dotRR(top.r, x.r) >= opt.same ? group : rest).push(x);
    const next = rest[0] || null;
    const v = { top: top.id, s: top.s, group: group.map((x) => x.id), next: next ? next.id : null, ns: next ? next.s : null,
      sure: top.s >= opt.minS && (!next || top.s - next.s >= opt.gap) };
    return { ranked: ranked.map((x) => ({ id: x.id, s: x.s })), v, pics: use.length };
  };
  root.PM = PM;
})(typeof self !== "undefined" ? self : this);

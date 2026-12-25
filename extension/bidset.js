// The bid settings (the "% of market" dial, refunds, margins, sale channel) are one set for the desktop and the phone
// (Derek, 2026-12-25: "for mobile bidding and desktop bidding, it should be exactly the same"). They sit in
// bid-settings.json in the PRIVATE cardcomp-data repo: CardComp on the desktop writes it through here, the desktop and the
// phone app read it. Bounds are checked here before a write and again in the app after every read (bidsetClean), so an odd
// file is ignored, never bid from. Writes that one file and nothing else.
const BS_FILE = { owner: "pm-derek", repo: "cardcomp-data", branch: "main", path: "bid-settings.json" };
const BS_NUM = { sellpct: [80, 110], losspct: [0, 10], tgtmargin: [0, 60], tgtprofit: [0, 500], minprofit: [0, 50] };
function bidsetCheck(d) {   // the set with only its known fields, or null
  const s = d && d.v === 1 && d.s, t = d && Date.parse(d.at); if (!s || !(t > 0) || t > Date.now() + 864e5) return null;
  const o = {};
  for (const k in BS_NUM) { const v = s[k]; if (typeof v !== "number" || !(v >= BS_NUM[k][0] && v <= BS_NUM[k][1])) return null; o[k] = v; }
  if (typeof s.speed !== "boolean" || typeof s.autotier !== "boolean" || !["low", "mix", "reg"].includes(s.chan)) return null;
  o.speed = s.speed; o.autotier = s.autotier; o.chan = s.chan; o.mult = {};
  for (const c of ["NM", "LP", "MP", "HP", "DMG"]) { const v = s.mult && s.mult[c]; if (typeof v !== "number" || !(v > 0 && v <= 1)) return null; o.mult[c] = v; }
  return { v: 1, at: new Date(t).toISOString(), s: o };
}
const BS_API = `https://api.github.com/repos/${BS_FILE.owner}/${BS_FILE.repo}/contents/${BS_FILE.path}`;
async function bidsetRead(get, tok) {   // {none} | {set, sha}
  const g = await get(`${BS_API}?ref=${BS_FILE.branch}&t=${Date.now()}`, { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" }, cache: "no-store" });
  if (g.status === 404) {   // GitHub also answers 404 to a key that cannot see the repo: "no file yet" only when the repo itself reads
    const r = await get(`https://api.github.com/repos/${BS_FILE.owner}/${BS_FILE.repo}`, { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" }, cache: "no-store" });
    if (!r.ok) throw new Error("the GitHub token cannot read cardcomp-data");
    return { none: true };
  }
  if (!g.ok) throw new Error("GitHub " + g.status);
  const j = await g.json(); let set = null;
  try { set = bidsetCheck(JSON.parse(atob(String(j.content || "").replace(/\s/g, "")))); } catch (_) {}
  return { set, sha: j.sha };
}
async function bidsetGet(deps) {
  deps = deps || {};
  const tok = deps.token != null ? deps.token : await token(); if (!tok) return { ok: false, why: "no GitHub token (extension options)" };
  const r = await bidsetRead(deps.fetch || fetch, tok);
  return r.none ? { ok: false, none: true, why: "none" } : { ok: true, set: r.set };
}
async function bidsetSave(raw, deps) {
  deps = deps || {};
  const set = bidsetCheck(raw); if (!set) return { ok: false, why: "a setting is out of range" };
  const tok = deps.token != null ? deps.token : await token(); if (!tok) return { ok: false, why: "no GitHub token (extension options)" };
  const get = deps.fetch || fetch;
  for (let i = 0; i < 2; i++) {
    const cur = await bidsetRead(get, tok);
    if (cur.set && Date.parse(cur.set.at) > Date.parse(set.at)) return { ok: false, newer: true, why: "changed on another screen" };
    if (cur.set && JSON.stringify(cur.set) === JSON.stringify(set)) return { ok: true, unchanged: true };
    const body = { message: `Bid settings: sells at ${set.s.sellpct}% of market`, branch: BS_FILE.branch, content: btoa(JSON.stringify(set) + "\n") };
    if (cur.sha) body.sha = cur.sha;
    const p = await get(BS_API, { method: "PUT", headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json", "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (p.ok) return { ok: true };
    if (p.status !== 409 && p.status !== 422) return { ok: false, why: "GitHub " + p.status };
  }
  return { ok: false, why: "GitHub conflict, try again" };
}
if (typeof module !== "undefined") module.exports = { bidsetCheck, bidsetGet, bidsetSave };

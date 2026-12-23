// הרצה חוזרת של מה שהבוט דחה, שלח וחסם ככפול (לוג pm2) מול הקוד הנוכחי, כדי למצוא נסיעות שנדחו בטעות (קריאה בלבד).
//   node tools/replay-rejected.mjs <תיקיית-נתונים> [תיקיית-קוד-ישנה] [קובץ-פלט]
// עם קוד ישן: מראה בדיוק אילו הודעות השתנו בין שתי הגרסאות. בלוג נשמרים רק 80 התווים הראשונים של כל הודעה.
// הפלט מכיל טקסטים של נסיעות: לא לשמור אותו בריפו (הריפו ציבורי).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [dir, oldCode, outArg] = process.argv.slice(2);
if (!dir) throw new Error("צריך תיקיית נתונים");
const DAY = 24 * 60 * 60 * 1000;
const here = path.dirname(fileURLToPath(import.meta.url));
const engine = async (root) => {
  const at = (f) => import(pathToFileURL(path.join(root, f)).href);
  const m = await at("matcher.js");
  await at("near-search.js");
  return m;
};
const now = await engine(path.join(here, ".."));
const old = oldCode ? await engine(path.resolve(oldCode)) : null;

const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) f.isDirectory() ? walk(path.join(d, f.name)) : files.push(path.join(d, f.name));
})(dir);
const usage = JSON.parse(fs.readFileSync(files.find((f) => path.basename(f) === "usage-log.json"), "utf8"));
const lastSample = Math.max(...usage.sessions.map((s) => s.endedAt || s.lastSeen || s.startedAt));

// לקובץ שנסגר בחצות יש תאריך בשם. הוא מכיל את היממה שלפניו. הקובץ הפעיל: מהסגירה האחרונה ועד הסוף
const logs = files.filter((f) => /\.log$/.test(f)).map((f) => {
  const m = path.basename(f).match(/(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})/);
  return { f, end: m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : 0 };
});
const lastClosed = Math.max(0, ...logs.map((l) => l.end));

const searchesIn = (phone, from, to) => {
  const list = new Map();
  for (const s of usage.sessions) {
    if (s.phone !== phone || s.startedAt > to || (s.endedAt || s.lastSeen || s.startedAt) < from) continue;
    for (const x of s.searches || []) if (x.kind !== "near" && x.mode) list.set(`${x.mode}|${x.origin}|${x.destination}`, x);
  }
  return [...list.values()];
};
const check = (m, text, s) => m.matchesAnySearch(text, { active: true, searches: [s] }, "");
const flat = (t) => t.replace(/\s*\n\s*/g, " / ");
const add = (map, key, row) => {
  const hit = map.get(key) || { ...row, count: 0 };
  hit.count += 1;
  map.set(key, hit);
};

const suspicious = new Map();
const gained = new Map();
const lost = new Map();
const dups = new Map();
const dupPairs = new Map();
const cache = new Map();
for (const { f, end } of logs) {
  const to = end || lastSample;
  const from = end ? end - DAY : lastClosed;
  const lastSent = new Map();
  for (const line of fs.readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/\[(נדחה|נשלח לנהג|כפילות) (\d+)[^\]]*\] ?(.*)$/);
    if (!m) continue;
    const [, kind, phone, rest] = m;
    const t = kind === "נשלח לנהג" ? rest.match(/"(.*)" \| קבוצה:/) : rest.match(/ \| "(.*)"\s*$/);
    if (!t) continue;
    const text = t[1].replace(/ \/ /g, "\n").trim();
    if (kind === "נשלח לנהג") lastSent.set(phone, [text, ...(lastSent.get(phone) || [])].slice(0, 15));
    if (kind === "כפילות") {
      const reason = rest.split(" | ")[0].replace(/\([^)]*\)/g, "").trim();
      dups.set(reason, (dups.get(reason) || 0) + 1);
      // כפילות שנחסמה, מול הנסיעה הכי דומה שנשלחה לפניה: דמיון נמוך = אולי נסיעה אחרת שנחסמה בטעות
      const words = new Set(now.normalizeText(text).split(" "));
      let best = { score: -1, text: "" };
      for (const prev of lastSent.get(phone) || []) {
        const w = new Set(now.normalizeText(prev).split(" "));
        const same = [...words].filter((x) => w.has(x)).length;
        const score = same / (words.size + w.size - same || 1);
        if (score > best.score) best = { score, text: prev };
      }
      add(dupPairs, `${reason}|${now.normalizeText(text)}`, { reason, score: Math.round(best.score * 100), text: flat(text), prev: flat(best.text) });
      continue;
    }
    const key = `${f}|${phone}|${kind}|${text}`;
    if (!cache.has(key)) {
      const list = searchesIn(phone, from, to);
      const rows = [];
      const junk = now.nonRideReason(text);
      for (const s of list) {
        const v = junk ? { ok: false, reason: junk } : check(now, text, s);
        const before = old ? check(old, text, s) : null;
        const label = `${s.mode}:${s.origin || ""}${s.destination ? `>${s.destination}` : ""}`;
        const row = { search: label, reason: v.reason, text: flat(text) };
        if (kind === "נדחה") {
          if (before && !before.ok && v.ok) rows.push([gained, row]);
          // עיר החיפוש מוזכרת בראש ההודעה, ובכל זאת נדחתה
          const first = now.findPlaces(text.split("\n").slice(0, 3).join("\n"));
          const mentions = first.some((p) => p.city === s.origin || p.city === s.destination);
          if (!v.ok && !junk && mentions && !/הכיוון הפוך|כיעד ולא כמוצא/.test(v.reason)) rows.push([suspicious, row]);
        } else if (before && before.ok && !v.ok) rows.push([lost, { ...row, was: before.reason }]);
      }
      cache.set(key, rows);
    }
    for (const [map, row] of cache.get(key)) add(map, `${row.search}|${now.normalizeText(row.text)}`, row);
  }
}

const out = [];
const list = (title, map, max, fmt) => {
  const rows = [...map.values()].sort((a, b) => b.count - a.count);
  out.push(`\n## ${title}: ${rows.length} הודעות שונות`);
  for (const r of rows.slice(0, max)) out.push(fmt(r));
};
if (old) {
  list("נדחו ועכשיו היו מגיעות", gained, 400, (r) => `×${r.count} [${r.search}] ${r.text} (${r.reason})`);
  list("נשלחו ועכשיו לא היו מגיעות", lost, 200, (r) => `×${r.count} [${r.search}] ${r.text} (היה: ${r.was} | עכשיו: ${r.reason})`);
}
const byReason = new Map();
for (const r of suspicious.values()) {
  const k = `${r.search} | ${r.reason.replace(/\(.*?\)/g, "").replace(/\d+/g, "N").trim()}`;
  byReason.set(k, [...(byReason.get(k) || []), r]);
}
out.push(`\n## עיר החיפוש מוזכרת, ונדחתה: ${suspicious.size} הודעות שונות`);
for (const [k, rows] of [...byReason].sort((a, b) => b[1].length - a[1].length)) {
  out.push(`### ${k} (${rows.length})`);
  for (const r of rows.sort((a, b) => b.count - a.count).slice(0, 25)) out.push(`×${r.count} ${r.text}`);
}
out.push(`\n## כפילויות לפי סיבה\n${JSON.stringify(Object.fromEntries(dups), null, 1)}`);
out.push("### הכי פחות דומות לנסיעה שנשלחה");
for (const r of [...dupPairs.values()].sort((a, b) => a.score - b.score).slice(0, 80)) out.push(`${r.score}% (${r.reason}) ${r.text} <= ${r.prev}`);
const text = out.join("\n");
if (outArg) fs.writeFileSync(outArg, text);
console.log(outArg ? `נכתב ${outArg}` : text);

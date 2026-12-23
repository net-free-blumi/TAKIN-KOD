// מעבר על הכתובות של כל הנסיעות שנשלחו: מה כתוב בהודעה, מה מוצג באפליקציה ומה מוקרא (קריאה בלבד).
//   node tools/review-addresses.mjs <תיקיית-נתונים> [תיקיית-קוד-ישנה] [קובץ-פלט]
// כל נסיעה עם מילה שלא הובנה, זיהוי בכתיב אחר, או תווית שהיא לא מקום, מודפסת לבדיקה. עם קוד ישן: רק מה שהשתנה.
// הפלט מכיל טקסטים של נסיעות: לא לשמור אותו בריפו (הריפו ציבורי).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const [dir, oldCode, outArg] = process.argv.slice(2);
if (!dir) throw new Error("צריך תיקיית נתונים");
const here = path.dirname(fileURLToPath(import.meta.url));
const engine = async (root) => {
  const at = (f) => import(pathToFileURL(path.join(root, f)).href);
  return { ...(await at("driver-app-address.js")), ...(await at("driver-app-route.js")), ...(await at("matcher.js")) };
};
const now = await engine(path.join(here, ".."));
const old = oldCode ? await engine(path.resolve(oldCode)) : null;

const rides = new Map();
(function walk(d) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const full = path.join(d, f.name);
    if (f.isDirectory()) walk(full);
    else if (/^rides-\d+.*\.json$/.test(f.name)) {
      for (const r of JSON.parse(fs.readFileSync(full, "utf8")).rides || []) if (!r.manual && r.text) {
        // אותה נסיעה בלי שורת השעה, הטלפון והחתימה
        const key = now.normalizeText(now.rideLines(r.text).join("\n"));
        const hit = rides.get(key);
        if (hit) hit.count += 1;
        else rides.set(key, { text: r.text, group: r.group || "", count: 1 });
      }
    }
  }
})(dir);

const strip = (w) => w.replace(/^(?:ומ|ול|וב|מה|לה|בה|[ומלב])(?=[א-ת]{2,})/, "");
const side = (s) => (s ? `${s.label || "-"}${s.hood ? ` (${s.hood})` : ""} [${s.kind}/${s.precision}]` : "-");
function view(m, r) {
  const a = m.rideAddress(r.text);
  const route = m.describeRoute(r.text, { group: r.group });
  return { a, title: route.title || `${route.from || ""} ← ${route.to || ""}`, line: `${a.fromCity || "?"}${a.kind === "internal" ? " פנימי" : `>${a.toCity || "?"}`} | ${side(a.pickup)} -> ${side(a.drop)}`, spoken: route.spokenDetail };
}

const out = [];
const stats = { rides: rides.size, clean: 0, review: 0, changed: 0 };
for (const r of [...rides.values()].sort((a, b) => b.count - a.count)) {
  const v = view(now, r);
  const core = now.rideLines(r.text).join(" / ");
  const words = now.tokensOf(core).filter((w) => /[א-ת]{2,}/.test(w));
  const inCity = new Set();
  const norm = now.normalizeText(core).split(" ");
  for (const p of now.findPlaces(core)) if (p.kind === "alias" || p.kind === "village") for (let k = p.start; k <= p.end; k++) inCity.add(norm[k]);
  const shown = new Set([v.a.pickup?.label, v.a.pickup?.hood, v.a.drop?.label, v.a.drop?.hood].filter(Boolean).flatMap((s) => now.normalizeText(s).split(" ")));
  // מילים בהודעה שלא נכנסו לשום מקום, ומילים שמוצגות ולא כתובות בהודעה
  const left = words.filter((w) => !inCity.has(w) && !shown.has(w) && !shown.has(strip(w)) && !now.isAddressNoise(w));
  const invented = [...shown].filter((w) => /[א-ת]{2,}/.test(w) && w !== "רמה" && !words.some((t) => t === w || strip(t) === w));
  const guess = [v.a.pickup, v.a.drop].some((s) => s?.label && s.kind === "text");
  if (old) {
    const b = view(old, r);
    if (b.line === v.line && b.spoken === v.spoken) continue;
    stats.changed += 1;
    out.push(`×${r.count} ${core}\n   לפני: ${b.line} 🔊 ${b.spoken}\n   אחרי: ${v.line} 🔊 ${v.spoken}`);
    continue;
  }
  if (!left.length && !invented.length && !guess) {
    stats.clean += 1;
    continue;
  }
  stats.review += 1;
  out.push(`×${r.count} ${core} => ${v.line}${left.length ? ` | לא הובן: ${left.join(",")}` : ""}${invented.length ? ` | לא כתוב: ${invented.join(",")}` : ""} 🔊 ${v.spoken}`);
}
const text = `${JSON.stringify(stats)}\n${out.join("\n")}`;
if (outArg) fs.writeFileSync(outArg, text);
console.log(outArg ? `${JSON.stringify(stats)} נכתב ${outArg}` : text);

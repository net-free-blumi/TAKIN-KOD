// בונה את places-il.json: כל היישובים, השכונות והרחובות בישראל, מהמאגר הרשמי של data.gov.il
// (רשימת יישובים 5c78e9fa-c2e2-4771-93ff-7f400a12f7ba, רשימת רחובות 9ad3862c-8391-4b2f-84a4-2d4c68625f4b).
//   node tools/build-places-il.mjs <settlements.json> <streets-all.json>
// streets-all.json = מערך של [יישוב, רחוב, סמל רחוב]. סמל 6000-6999 = שכונה, 9000 = שם היישוב עצמו.
// cities.json נשאר הבסיס וגובר תמיד. הקובץ הזה רק משלים מה שחסר (matcher.js).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const [settlementsFile, streetsFile] = process.argv.slice(2);
if (!settlementsFile || !streetsFile) throw new Error("צריך קובץ יישובים וקובץ רחובות");

const clean = (s) => String(s || "")
  .replace(/\([^)]*\)/g, " ")
  .replace(/[״"]/g, "\"")
  .replace(/\s*-\s*/g, " ")
  .replace(/\s+/g, " ")
  .trim();

const towns = new Map(); // שם -> { name, neighborhoods:Set, streets:Set }
const town = (raw) => {
  const name = clean(raw);
  if (!name) return null;
  if (!towns.has(name)) towns.set(name, { name, neighborhoods: new Set(), streets: new Set() });
  return towns.get(name);
};

for (const r of JSON.parse(fs.readFileSync(settlementsFile, "utf8")).result.records) town(r["שם_ישוב"]);

// "ש רמת אשכול" / "שכ גבעת שאול" / "שכונת ..." -> השם עצמו
const neighborhoodName = (s) => clean(s).replace(/^(?:שכונת|שכ'?|ש'?)\s+/, "").trim();
// "שד לוי אשכול" -> גם "שדרות לוי אשכול" (ב-normalizeText הגרש נמחק)
const streetName = (s) => clean(s).replace(/^שד\s+/, "שדרות ").replace(/^רח\s+/, "").trim();

for (const [townName, street, code] of JSON.parse(fs.readFileSync(streetsFile, "utf8"))) {
  const t = town(townName);
  if (!t || Number(code) === 9000) continue;
  if (Number(code) >= 6000 && Number(code) < 7000) {
    const n = neighborhoodName(street);
    if (n.length >= 3) t.neighborhoods.add(n);
  } else {
    const s = streetName(street);
    if (s.length >= 3) t.streets.add(s);
  }
}

const out = {
  _note: "נוצר ע\"י tools/build-places-il.mjs מהמאגר הרשמי (data.gov.il). לא לערוך ביד: לתיקונים, cities.json גובר.",
  towns: [...towns.values()].sort((a, b) => a.name.localeCompare(b.name, "he")).map((t) => ({
    name: t.name,
    neighborhoods: [...t.neighborhoods].sort(),
    streets: [...t.streets].sort(),
  })),
};
const file = path.join(here, "..", "places-il.json");
fs.writeFileSync(file, JSON.stringify(out));
console.log(`✅ ${out.towns.length} יישובים, ${out.towns.reduce((n, t) => n + t.neighborhoods.length, 0)} שכונות, ${out.towns.reduce((n, t) => n + t.streets.length, 0)} רחובות -> ${file}`);

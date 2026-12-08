// בונה את street-points.json: נקודה אמיתית לכל רחוב (ולכל בית שיש לו כתובת) בערים שהנהגים עובדים בהן.
// המקור: OpenStreetMap דרך Overpass. רץ על מחשב עם אינטרנט פתוח, לא בשרת:
//   node tools/build-street-points.mjs            (כל הערים)
//   node tools/build-street-points.mjs "בית שמש"  (עיר אחת, מתמזג עם הקובץ הקיים)
// הפלט: { "בית שמש": { "נהר הירדן": { c: [lat, lng], h: { "12": [lat, lng] } } } }
// c = נקודה על הרחוב עצמו (קטע הרחוב הקרוב למרכז שלו), h = בתים עם מספר.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "..", "street-points.json");

// שם העיר בבוט -> השם של הגבול המוניציפלי ב-OSM
const CITIES = {
  "בית שמש": "בית שמש",
  "ירושלים": "ירושלים",
  "בני ברק": "בני ברק",
  "מודיעין עילית": "מודיעין עילית",
  "ביתר עילית": "ביתר עילית",
  "אלעד": "אלעד",
};
const SERVERS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

const round = (n) => Math.round(n * 100000) / 100000;
const clean = (s) => String(s || "").replace(/[״]/g, "\"").replace(/[׳]/g, "'").replace(/\s+/g, " ").trim();

async function overpass(query) {
  let last;
  for (const url of SERVERS) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "nahagim-street-points/1.0" },
        body: `data=${encodeURIComponent(query)}`,
      });
      if (!res.ok) throw new Error(`${url} ${res.status}`);
      return await res.json();
    } catch (err) {
      last = err;
      console.warn("שרת Overpass לא ענה, מנסה את הבא:", err.message);
    }
  }
  throw last;
}

const point = (el) => (el.center ? [el.center.lat, el.center.lon] : Number.isFinite(el.lat) ? [el.lat, el.lon] : null);
const names = (tags) => [...new Set([tags["name:he"], tags.name, tags.old_name, tags.alt_name].filter(Boolean).flatMap((n) => n.split(";")).map(clean))]
  .filter((n) => /[א-ת]/.test(n));

async function buildCity(city, osmName) {
  const query = `[out:json][timeout:300];
area["boundary"="administrative"]["name"="${osmName}"]->.a;
way(area.a)["highway"]["name"];
out center tags;
nwr(area.a)["addr:housenumber"]["addr:street"];
out center tags;`;
  const data = await overpass(query);
  const segments = new Map(); // רחוב -> נקודות של קטעים
  const houses = new Map(); // רחוב -> מספר -> נקודה
  for (const el of data.elements || []) {
    const p = point(el);
    if (!p) continue;
    const tags = el.tags || {};
    if (tags.highway && el.type === "way") {
      for (const n of names(tags)) {
        if (!segments.has(n)) segments.set(n, []);
        segments.get(n).push(p);
      }
    }
    if (tags["addr:housenumber"] && tags["addr:street"]) {
      const street = clean(tags["addr:street"]);
      if (!/[א-ת]/.test(street)) continue;
      if (!houses.has(street)) houses.set(street, {});
      for (const num of String(tags["addr:housenumber"]).split(/[;,]/)) {
        const n = num.trim().replace(/\s+/g, "");
        if (/^\d{1,4}[א-ת]?$/.test(n) && !houses.get(street)[n]) houses.get(street)[n] = [round(p[0]), round(p[1])];
      }
    }
  }
  const result = {};
  for (const [street, list] of segments) {
    // קטע הרחוב הקרוב לממוצע: נקודה שנמצאת על הרחוב גם כשהרחוב מתעקל
    const mean = [list.reduce((s, p) => s + p[0], 0) / list.length, list.reduce((s, p) => s + p[1], 0) / list.length];
    const best = list.reduce((a, b) => ((a[0] - mean[0]) ** 2 + (a[1] - mean[1]) ** 2 <= (b[0] - mean[0]) ** 2 + (b[1] - mean[1]) ** 2 ? a : b));
    result[street] = { c: [round(best[0]), round(best[1])] };
  }
  for (const [street, h] of houses) {
    if (!result[street]) {
      const pts = Object.values(h);
      result[street] = { c: [round(pts.reduce((s, p) => s + p[0], 0) / pts.length), round(pts.reduce((s, p) => s + p[1], 0) / pts.length)] };
    }
    result[street].h = h;
  }
  return result;
}

const only = process.argv[2];
const out = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
out._note = "נוצר ע\"י tools/build-street-points.mjs מ-OpenStreetMap (ODbL). לא לערוך ביד.";
for (const [city, osmName] of Object.entries(CITIES)) {
  if (only && only !== city) continue;
  const streets = await buildCity(city, osmName);
  const count = Object.keys(streets).length;
  const houseCount = Object.values(streets).reduce((s, v) => s + Object.keys(v.h || {}).length, 0);
  if (!count) {
    console.warn(`${city}: לא נמצאו רחובות, משאיר את מה שהיה`);
    continue;
  }
  out[city] = streets;
  console.log(`${city}: ${count} רחובות, ${houseCount} בתים`);
  // לא להעמיס על השרת החינמי
  await new Promise((r) => setTimeout(r, 5000));
}
fs.writeFileSync(OUT, JSON.stringify(out));
console.log("נכתב", OUT, Math.round(fs.statSync(OUT).size / 1024), "KB");

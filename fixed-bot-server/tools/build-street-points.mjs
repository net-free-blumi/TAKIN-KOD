// בונה את street-points.json: נקודה אמיתית לכל רחוב (ולכל בית שיש לו כתובת) בערים שהנהגים עובדים בהן.
// המקור: OpenStreetMap דרך Overpass. רץ על מחשב עם אינטרנט פתוח, לא בשרת:
//   node tools/build-street-points.mjs            (כל הערים)
//   node tools/build-street-points.mjs "בית שמש"  (עיר אחת, מתמזג עם הקובץ הקיים)
// הפלט (תיקיית street-points, קובץ לכל עיר): { "בית שמש": { "נהר הירדן": { c: [lat, lng], h: { "12": [lat, lng] } }, ... }, "_poi": {...}, "_towns": {...} }
// c = נקודה על הרחוב עצמו (קטע הרחוב הקרוב למרכז שלו), h = בתים עם מספר.
// _poi: { "בית שמש": { "קניון נעימי": [lat, lng] } } מקומות עם שם (קניונים, בתי חולים, תחנות, שכונות)
// _towns: { "צרעה": [lat, lng] } מרכז של כל יישוב בארץ, כדי שתמיד יהיה מיקום
//   node tools/build-street-points.mjs towns   (רק היישובים)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, "..", "street-points");

// כל הערים שהבוט מכיר (cities.json). שם אחר ב-OSM: כאן
const OSM_NAME = { "תל אביב": "תל אביב-יפו", "מודיעין": "מודיעין-מכבים-רעות", "פתח תקווה": "פתח תקווה", "יהוד": "יהוד מונוסון", "טלזסטון": "קרית יערים" };
// ב-OSM כותבים "קרית" (יו"ד אחת)
const osmNameOf = (c) => OSM_NAME[c] || c.replace(/^קריית /, "קרית ");
// לא עיר עם רחובות: אזור, שדה תעופה, בית חולים, או שכונה של ירושלים
const SKIP = new Set(['נתב"ג', "שומרון", "גוש עציון", "ים המלח", "אסף הרופא", "עין כרם"]);
// בתים עם מספר: רק בערים שהנהגים עובדים בהן הכי הרבה (כדי שהקבצים לא יהיו ענקיים)
const HOUSES = new Set(["בית שמש", "ירושלים", "בני ברק", "מודיעין עילית", "ביתר עילית", "אלעד", "טלזסטון", "גבעת זאב", "פתח תקווה", "אשדוד", "צפת", "טבריה", "רכסים", "עמנואל", "חריש", "קריית גת", "נתיבות", "אופקים"]);
const cityList = JSON.parse(fs.readFileSync(path.join(here, "..", "cities.json"), "utf8")).cities.map((c) => c.name);
const CITIES = Object.fromEntries([...new Set(cityList)].filter((c) => !SKIP.has(c)).map((c) => [c, osmNameOf(c)]));
const SERVERS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

const round = (n) => Math.round(n * 100000) / 100000;
const clean = (s) => String(s || "").replace(/[״]/g, "\"").replace(/[׳]/g, "'").replace(/\s+/g, " ").trim();

// השרתים החינמיים עמוסים לפעמים ("at capacity"): עוד סבב אחרי המתנה שהולכת וגדלה
async function overpass(query) {
  let last;
  for (const wait of [0, 30, 60, 120]) {
    if (wait) {
      console.warn(`כל השרתים עמוסים, מחכה ${wait} שניות ומנסה שוב`);
      await new Promise((r) => setTimeout(r, wait * 1000));
    }
    try {
      return await overpassOnce(query);
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

async function overpassOnce(query) {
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

function cityQuery(rawName, houses, around = 0, placeArea = false) {
  const osmName = rawName.replace(/\\/g, "\\\\").replace(/"/g, '\\"'); // כפר חב"ד
  // גבול מוניציפלי, או שטח של היישוב, ובלעדיהם (יישוב קטן) 2.5 ק"מ סביב הנקודה של היישוב
  const scope = around ? `(around.c:${around})` : "(area.a)";
  const head = around
    ? `node["place"~"^(city|town|village|hamlet)$"]["name"="${osmName}"]->.c;`
    : placeArea
      ? `way["place"~"^(city|town|village)$"]["name"="${osmName}"];map_to_area->.a;`
      : `area["boundary"="administrative"]["name"="${osmName}"]->.a;`;
  return `[out:json][timeout:300];
${head}
way${scope}["highway"]["name"];
out center tags;
${houses ? `nwr${scope}["addr:housenumber"]["addr:street"];\nout center tags;` : ""}
nwr${scope}["name"][~"^(amenity|shop|railway|place|leisure|tourism|healthcare|public_transport|landuse)$"~"."];
out center tags;`;
}

async function buildCity(city, osmName) {
  let data = await overpass(cityQuery(osmName, HOUSES.has(city)));
  const hasStreets = (d) => (d.elements || []).some((e) => e.tags?.highway);
  // מודיעין עילית: אין גבול מוניציפלי, רק שטח עם place=city
  if (!hasStreets(data)) data = await overpass(cityQuery(osmName, HOUSES.has(city), 0, true));
  if (!hasStreets(data)) data = await overpass(cityQuery(osmName, HOUSES.has(city), 2500));
  const segments = new Map(); // רחוב -> נקודות של קטעים
  const houses = new Map(); // רחוב -> מספר -> נקודה
  const poi = {};
  for (const el of data.elements || []) {
    const p = point(el);
    if (!p) continue;
    const tags = el.tags || {};
    if (!tags.highway && !tags["addr:housenumber"] && tags.name) {
      for (const n of names(tags)) if (!poi[n]) poi[n] = [round(p[0]), round(p[1])];
      continue;
    }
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
  return { streets: result, poi };
}

// שם לצורך השוואה בין המאגר הרשמי (places-il.json) ל-OSM: "מודיעין-מכבים-רעות" = "מודיעין מכבים רעות", "קרית" = "קריית"
const townKey = (s) => clean(s).replace(/\(.*?\)/g, " ").replace(/["'`\-–־]/g, " ").replace(/קריית/g, "קרית").replace(/\s+/g, " ").trim();

async function buildTowns() {
  // מלבן שמכסה את כל הארץ כולל יהודה ושומרון (הגבול הרשמי של ישראל ב-OSM לא כולל אותם, ולכן חסרו
  // חשמונאים, מתתיהו, כפר האורנים, מודיעין עילית, ביתר עילית וכו')
  const data = await overpass(`[out:json][timeout:300];
node(29.45,34.2,33.35,35.9)["place"~"^(city|town|village|hamlet|isolated_dwelling|locality)$"]["name"];
out;`);
  const towns = {};
  const byKey = new Map();
  // קודם יישובים אמיתיים, ורק אחר כך "locality" (שם של מקום בלי תושבים) כדי שלא ידרוס יישוב
  const rank = (el) => (["city", "town", "village", "hamlet"].includes(el.tags?.place) ? 0 : 1);
  const elements = (data.elements || []).filter((el) => Number.isFinite(el.lat) && Number.isFinite(el.lon)).sort((a, b) => rank(a) - rank(b));
  for (const el of elements) {
    for (const n of names(el.tags)) {
      const p = [round(el.lat), round(el.lon)];
      if (rank(el) === 0 && !towns[n]) towns[n] = p;
      if (!byKey.has(townKey(n))) byKey.set(townKey(n), p);
    }
  }
  // כל יישוב מהמאגר הרשמי מקבל נקודה גם כשהשם שלו כתוב אחרת ב-OSM
  const il = JSON.parse(fs.readFileSync(path.join(here, "..", "places-il.json"), "utf8")).towns || [];
  const missing = [];
  for (const { name } of il) {
    if (towns[name]) continue;
    const p = byKey.get(townKey(name));
    if (p) towns[name] = p;
    else missing.push(name);
  }
  if (missing.length) console.log(`יישובים מהמאגר הרשמי בלי נקודה ב-OSM (${missing.length}):`, missing.join(", "));
  return towns;
}

// קובץ לכל עיר: street-points/<עיר>.json = { streets, poi }, ו-_towns.json לכל היישובים.
// ריצה חוזרת ממשיכה מאיפה שעצרה (עיר שכבר נבנתה לא נבנית שוב, אלא עם --force)
const args = process.argv.slice(2);
const force = args.includes("--force");
const only = args.find((a) => !a.startsWith("--"));
fs.mkdirSync(OUT, { recursive: true });
// כפר חב"ד: אין " בשם קובץ בווינדוס, שומרים עם ״ (driver-app-address.js קורא כך)
const fileOf = (name) => path.join(OUT, `${name.replace(/"/g, "״")}.json`);
const NOTE = "נוצר ע\"י tools/build-street-points.mjs מ-OpenStreetMap (ODbL). לא לערוך ביד.";
if ((!only || only === "towns") && (force || only === "towns" || !fs.existsSync(fileOf("_towns")))) {
  const towns = await buildTowns();
  console.log("יישובים:", Object.keys(towns).length);
  // לא לדרוס קובץ טוב בתשובה חלקית מהשרת
  if (Object.keys(towns).length > 500) fs.writeFileSync(fileOf("_towns"), JSON.stringify({ _note: NOTE, towns }));
}
let total = 0;
for (const [city, osmName] of Object.entries(CITIES)) {
  if (only && only !== city) continue;
  if (!only && !force && fs.existsSync(fileOf(city))) continue;
  let built;
  try {
    built = await buildCity(city, osmName);
  } catch (err) {
    console.warn(`${city}: נכשל (${err.message}), ממשיך לעיר הבאה. אפשר להריץ שוב אחר כך`);
    continue;
  }
  const { streets, poi } = built;
  const count = Object.keys(streets).length;
  const houseCount = Object.values(streets).reduce((s, v) => s + Object.keys(v.h || {}).length, 0);
  if (!count) {
    console.warn(`${city}: לא נמצאו רחובות, משאיר את מה שהיה`);
    continue;
  }
  fs.writeFileSync(fileOf(city), JSON.stringify({ _note: NOTE, streets, poi }));
  total++;
  console.log(`${city}: ${count} רחובות, ${houseCount} בתים, ${Object.keys(poi).length} מקומות`);
  // לא להעמיס על השרת החינמי
  await new Promise((r) => setTimeout(r, 5000));
}
const size = fs.readdirSync(OUT).reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0);
console.log(`נבנו ${total} ערים. סה"כ בתיקייה:`, Math.round(size / 1024), "KB");

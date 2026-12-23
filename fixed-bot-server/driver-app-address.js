// כתובת האיסוף והיעד של נסיעה, כמו שנהג קורא אותה: "פנימי שמש · נהר הדן 5 ← רמה ב'".
// אחרי שיודעים באיזו עיר מדובר, מחפשים רחובות, שכונות ומקומות רק של העיר הזו
// (כך "ריש לקיש" או "הרב קוק" לא מתבלבלים עם עיר אחרת), ונותנים לכל אחד נקודה אמיתית:
// בית (אם יש מספר), רחוב, שכונה, ובמקרה הגרוע מרכז העיר. תמיד יש מיקום כשהעיר ידועה.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { findPlaces, normalizeText, extractPrice } from "./matcher.js";
import { BEIT_SHEMESH_ZONES, STREET_TO_ZONE_MAP } from "./geo-helper.js";
import { CITY_POINTS } from "./driver-app-geo.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const readJson = (name, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(path.join(here, name), "utf8"));
  } catch {
    return fallback;
  }
};

let data = null;
function load() {
  if (data) return data;
  data = {
    cities: readJson("cities.json", { cities: [] }),
    il: readJson("places-il.json", { towns: [] }),
    streets: readJson("streets-full.json", {}),
  };
  return data;
}

// נקודות אמיתיות מ-OpenStreetMap (tools/build-street-points.mjs): קובץ לכל עיר, נטען כשצריך
const pointsCache = new Map();
function cityPoints(city) {
  if (!pointsCache.has(city)) pointsCache.set(city, readJson(path.join("street-points", `${String(city).replace(/"/g, "״")}.json`), { streets: {}, poi: {} }));
  return pointsCache.get(city);
}
let townsCache = null;
// רק יישובים עם נקודה אמיתית (בנייה ישנה שמרה שמות בלי קואורדינטות)
const towns = () => (townsCache ||= Object.fromEntries(Object.entries(readJson(path.join("street-points", "_towns.json"), { towns: {} }).towns || {})
  .filter(([, p]) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))));

// ---------- מילים ----------

// מילים שמופיעות בשורות הנסיעה ואינן כתובת
const NOISE = new Set(`זמן זמנים זמןן יש זמן קצר קצרה קצרר קצררר מיידי מידי מידיי מיידית דחוף דחוףף עכשיו מעל מיניק מיני מינק מיניבוס ספיישל סטיישן
סיינה סינה סיאנה ויטו וכו וכדו נהגת נהג נהגים בלבד ביט פייבוקס פתק מזומן קבלה חובה נחת הוש הלוש הלוך חזור ושוב שקית משלוח משלוחים
קרטון קטן קטנה גדול נק נקודה נקודות תחנה בתוספת לבקש פה כאן שם באישי בפרטי פרטי זוג נפשות ילדים תינוק תינוקות תינוקי קליל אפשר לצרף
מרווח חדשה או ללא פון בלי עם אני משלם משלמת משלמות נותן נותנת העברה עולה יורד לא מק מהדרין כשרה ע מזוודות מזוודה כסא כיסא בוסטר
מתחייב למתחייב מימתחייב נסיעה נסיעות לקוח לקוחה משלם בביט בפייבוקס במזומן מחירון ריק מהיר עצלן טוב טובה ארוז אוכל מאוד וגם גם
נחמד נחמדה ותינוקי ותינוק בוקר ערב לילה הלילה צהריים מחר היום שעה דק דקות דקה ש שח שקל שקלים כ בערך בתוך רכב רכבים מסירה למסור כחצי חצי עד אחרי לפני
קו קבוע ראשון שני שלישי רביעי חמישי שישי ושבת שבת מוצש העברות ספר אישי בקבוצה קבוצה ולא תייג לתייג ההודעה אצל עבודה ושלום
קונה קונים לקנות מביא מביאה להביא לוקח לוקחת לקחת אוסף לאסוף מוריד להוריד ומביא ולוקח וקונה סידור סידורים קניות לחמניות לחם חלות חלה מכולת סופר תרופות פיצה
במקום עיצוב תופס תופסת פגאז מעטפה מעטפות בנחת מיד בסיום יציאה מהעיר אתה את שיכול שיכולה להחזיר קרובה קרוב אזור לפי לשעה נכון כמה רוצה הרשמה ההרשמה עומדת`.split(/\s+/));

/** מילה שאינה כתובת ("זמן", "ספיישל"). לכלי הבדיקה */
export const isAddressNoise = (word) => NOISE.has(word);

const ZONE_LETTERS = "אבגדה";
const PREFIXES = ["", "מ", "ל", "ב", "ו", "ומ", "ול", "וב", "מה", "לה", "בה", "ומה", "ולה"];
// כתיב מלא/חסר ושגיאות נפוצות: "קיסמא" = "קסמא", "חבציבה" = "חפציבה"
const loose = (s) => s.split(" ").map((w) => (w.length > 2 ? w[0] + w.slice(1).replace(/[יוא]/g, "") : w)
  .replace(/ך/g, "כ").replace(/ם/g, "מ").replace(/ן/g, "נ").replace(/[ףפ]/g, "ב").replace(/ץ/g, "צ").replace(/ק/g, "כ").replace(/ט/g, "ת").replace(/ס/g, "ש")).join(" ");

// ---------- אינדקס לכל עיר ----------

const CITY_ALIASES = { "תל אביב יפו": "תל אביב", "מודיעין מכבים רעות": "מודיעין", "קרית יערים": "טלזסטון" };
const indexCache = new Map();

/** וריאציות של שם רשמי, כמו שכותבים אותו בנסיעות */
function variants(raw) {
  const name = String(raw).replace(/\s+/g, " ").trim();
  const out = new Set([name]);
  const m = name.match(/^(?:שדרות|שד'|שד|רחוב|רח'|סמ'|סמ|סמטת|דרך|כיכר|ככר)\s+(.+)$/);
  if (m && !/^(?:דרך)/.test(name)) out.add(m[1]);
  if (/^(?:כיכר|ככר)\s/.test(name)) out.add(name.replace(/^ככר/, "כיכר")), out.add(name.replace(/^כיכר/, "ככר"));
  // "ישעיהו הנביא" = "הנביא ישעיהו" = "ישעיהו"
  let p = name.match(/^(\S+) (הנביא|הנביאה)$/);
  if (p) out.add(`${p[2]} ${p[1]}`);
  p = name.match(/^(הנביא|הנביאה) (\S+)$/);
  if (p) out.add(`${p[2]} ${p[1]}`);
  // "רבי יוסי בן קיסמא" -> "בן קיסמא", "רבי צדוק" -> "ר צדוק", "הרב קוק" -> "רב קוק"
  p = name.match(/^(?:רבי|רבינו|רבנו|הרב|רב|האדמו"?ר|האדמור) (.+)$/);
  if (p && p[1].includes(" ")) out.add(p[1]);
  if (/^הרב /.test(name)) out.add(name.replace(/^הרב /, "רב "));
  p = name.match(/ (בן \S+)$/);
  if (p && name.split(" ").length >= 3) out.add(p[1]);
  const words = name.split(" ");
  // "השר אלון יגאל" = "יגאל אלון"
  const title = name.match(/^(?:השר|השרה|ד"?ר|פרופ'?|השופט|המשורר|הסופר|האלוף|הנשיא) (.+ .+)$/);
  if (title) for (const v of variants(title[1])) out.add(v);
  // "החפץ חיים" = "חפץ חיים"
  if (words.length >= 2 && /^ה[א-ת]{2,}/.test(words[0]) && !/^(הר|הנביא|הנביאה|הרב)$/.test(words[0])) out.add(name.slice(1));
  // במאגר הרשמי שם משפחה קודם: "בן אליעזר אריה" = "אריה בן אליעזר", "רזיאל דוד" = "דוד רזיאל"
  if (words.length >= 2 && words.length <= 3 && !/^(נחל|נהר|הר|גבעת|רמת|שדרות|דרך|בית|כיכר|ככר|סמ|שביל|מעלה|מעלות|קרית|קריית|נווה|נוה|רמה|גני|שער|שערי|תלמוד|אור|אבן|הנביא|רבי|הרב|רב|האדמור|מר|עין|כפר|מבוא|משעול|שכונת)$/.test(words[0])) {
    out.add([words[words.length - 1], ...words.slice(0, -1)].join(" "));
  }
  return [...out];
}

// אותו רחוב בסדר אחר או עם תואר: "מוצפי הרב יעקב" = "הרב יעקב מוצפי"
// תואר של אדם בשם הרחוב: רק אז סוף השם הוא שם משפחה
const TITLE = /^(ה?רב|ה?רבי|ה?רבנית|ה?אדמו"?ר|ד"?ר|ה?שר|ה?מגיד|ה?גאון|פרופ|ה?צדיק|ה?חכם)$/;
const sameStreet = (tokens) => tokens.filter((t) => !/^(ה?רב|ה?רבי|ה?אדמור|דר|ה?שר|ה?מגיד)$/.test(t)).map((t) => loose(t)).sort().join(" ");

// שמות של ערים ושכונות בכל הארץ: לא ישמשו ככינוי של רחוב ("רמות", "ציון")
let placeWordsCache = null;
function placeWords() {
  if (placeWordsCache) return placeWordsCache;
  const set = new Set();
  const put = (n) => { for (const w of normalizeText(n || "").split(" ")) if (w.length >= 3) set.add(w); };
  for (const t of load().il.towns) { put(t.name); for (const n of t.neighborhoods || []) put(n); }
  for (const c of load().cities.cities) { put(c.name); for (const n of c.neighborhoods || []) put(n); }
  for (const n of Object.keys(towns())) put(n);
  return (placeWordsCache = set);
}

function townOf(city) {
  const key = (s) => normalizeText(s).replace(/קריית/g, "קרית");
  return load().il.towns.find((t) => key(t.name) === key(city) || CITY_ALIASES[normalizeText(t.name)] === city);
}

function cityIndex(city) {
  if (indexCache.has(city)) return indexCache.get(city);
  const { cities, streets } = load();
  const pts = cityPoints(city);
  const byFirst = new Map();
  const byLoose = new Map();
  const add = (raw, kind, extra = {}, display = null) => {
    for (const v of variants(raw)) {
      const key = normalizeText(v);
      if (!key || key.length < 2 || NOISE.has(key) || /^\d/.test(key)) continue;
      // שם במילה אחת: רק 3 אותיות ומעלה
      if (!key.includes(" ") && key.length < 3) continue;
      const tokens = key.split(" ");
      const shown = (display || v).trim().replace(new RegExp(`\\s+${city}$`), "") || (display || v).trim();
      const entry = { key, tokens, kind, name: (extra.alias || String(raw)).trim(), display: shown, ...extra };
      const list = byFirst.get(tokens[0]) || [];
      // חזק קודם: מקום עם נקודה גובר על שם בלי נקודה
      const same = list.find((e) => e.key === key);
      if (!same) list.push(entry);
      else if (extra.zone && !same.zone) same.zone = extra.zone;
      byFirst.set(tokens[0], list);
      const lk = loose(key);
      if (!byLoose.has(lk)) byLoose.set(lk, entry);
    }
  };

  const c = cities.cities.find((x) => x.name === city);
  const town = townOf(city);
  for (const s of town?.streets || []) add(s, "street");
  for (const s of streets[city] || []) add(s, "street");
  for (const s of c?.streets || []) add(s, "street");
  for (const n of town?.neighborhoods || []) if (!/^\d+$/.test(n)) add(n, "hood");
  for (const n of c?.neighborhoods || []) add(n, "hood");
  for (const s of Object.keys(pts.streets || {})) add(s, "street");
  for (const s of Object.keys(pts.poi || {})) add(s, "poi");
  for (const [alias, official] of Object.entries(CITY_ALIASES_SPOTS[city] || {})) add(official, "hood", {}, null), add(alias, "hood", { alias: official }, official);
  if (city === "בית שמש") {
    for (const [s, zone] of Object.entries(STREET_TO_ZONE_MAP)) if (!/\d/.test(s) && !/^רמ/.test(s)) add(s, BS_SPOTS[s] ? "hood" : "street", { zone });
    for (const [s, zone] of Object.entries(BS_SPOTS)) add(s, "hood", { zone });
  }
  // שם משפחה לבד ("מוצפי", "בירנבוים", "מעזריטש"): רק כשהוא שייך לרחוב אחד בעיר
  const last = new Map();
  for (const list of byFirst.values()) for (const e of list) {
    if (e.kind !== "street" || e.tokens.length < 2 || !e.tokens.some((t) => TITLE.test(t))) continue;
    let w = e.tokens[e.tokens.length - 1];
    if (w.length < 4 || NOISE.has(w) || SURNAME_SKIP.test(w)) continue;
    if (/^מ[א-ת]{4,}$/.test(w) && e.tokens[e.tokens.length - 2] && /^(ה?אדמו"?ר|ה?מגיד|ה?רבי?|ה?צדיק)$/.test(e.tokens[e.tokens.length - 2])) w = w.slice(1);
    const s = last.get(w) || new Set();
    s.add(sameStreet(e.tokens));
    last.set(w, Object.assign(s, { e }));
  }
  for (const [w, s] of last) {
    if (s.size !== 1 || (byFirst.get(w) || []).some((x) => x.key === w) || placeWords().has(w)) continue;
    add(w, "street", { alias: s.e.name }, s.e.name);
  }
  // הארוך קודם
  for (const list of byFirst.values()) list.sort((a, b) => b.tokens.length - a.tokens.length);
  const index = { byFirst, byLoose, city };
  indexCache.set(city, index);
  return index;
}

// מוקדים ושכונות בבית שמש, עם השכונה שלהם
const SURNAME_SKIP = /^(ה?חדש|ה?גדול|ה?קטן|ה?ראשון|ה?שני|ה?ישן|ה?עליון|ה?תחתון|צפון|דרום|מזרח|מערב|ירושלים|שמש|ברק|ישראל|ה?עיר|ה?שלום|ה?זהב|ה?מלך|ה?נביא|ה?כהן|ה?לוי|יעקב|אברהם|יצחק|משה|דוד|יוסף|אהרן|שמואל|אליהו|הרצל)$/;

const BS_SPOTS = {
  "חפציבה": "הקריה החרדית", "קריה": "הקריה החרדית", "הקריה": "הקריה החרדית", "קרייה": "הקריה החרדית", "הקרייה": "הקריה החרדית",
  "הקריה החרדית": "הקריה החרדית", "ביג": "מרכז ביג", "הביג": "מרכז ביג", "מרכז ביג": "מרכז ביג", "שער העיר": "מרכז ביג",
  "נעימי": "קניון נעימי", "קניון נעימי": "קניון נעימי", "סאן מול": "קניון נעימי", "ותיקה": "העיר הוותיקה", "וותיקה": "העיר הוותיקה",
  "הוותיקה": "העיר הוותיקה", "הותיקה": "העיר הוותיקה", "ישנה": "העיר הוותיקה", "הישנה": "העיר הוותיקה", "העיר הוותיקה": "העיר הוותיקה",
  "רמת אברהם": "רמת אברהם", "הר טוב": "הר טוב", "נווה שמיר": "רמה ה", "נוה שמיר": "רמה ה",
};

// קיצורים וכינויים שהסדרנים כותבים, לשם הרשמי
const CITY_ALIASES_SPOTS = {
  "בית שמש": { "רכבת": "תחנת הרכבת", "הרכבת": "תחנת הרכבת", "תחנת רכבת": "תחנת הרכבת", "בן קסמא": "רבי יוסי בן קיסמא", "קסמא": "רבי יוסי בן קיסמא" },
  "ירושלים": {
    "עיכ": "עין כרם", "עי כ": "עין כרם", "הדסה": "הדסה עין כרם", "הדסה עכ": "הדסה עין כרם", "פסגז": "פסגת זאב", "פאגז": "פסגת זאב",
    "גבעש": "גבעת שאול", "רמש": "רמת שלמה", "מאש": "מאה שערים", "שוק": "מחנה יהודה", "השוק": "מחנה יהודה", "כותל": "הכותל",
    "תחנה מרכזית": "תחנה מרכזית", "התחנה המרכזית": "תחנה מרכזית", "סנהדריה": "סנהדריה", "בעלזא": "קרית בעלז", "בעלז": "קרית בעלז", "ארנה": "פיס ארנה ירושלים", "פיס ארנה": "פיס ארנה ירושלים",
  },
  "בני ברק": { "חזוא": "חזון איש", "חזו א": "חזון איש", "רבי עקביא": "רבי עקיבא", "עקיבא": "רבי עקיבא" },
};
// "עין כרם" ו"אסף הרופא" הם יעדים נפרדים בבוט, אבל לנהג זה מקום בתוך העיר
const PARENT_CITY = { "עין כרם": "ירושלים" };

// ---------- נקודות ----------

const pt = (p) => (p && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? { lat: p[0], lng: p[1] } : null);

function pointOf(city, entry, number) {
  const pts = cityPoints(city);
  const streets = pts.streets || {};
  if (entry.kind === "street" || entry.kind === "hood") {
    const keys = [entry.name, entry.display, ...variants(entry.name)];
    let rec = null;
    for (const k of keys) if ((rec = streets[k])) break;
    if (!rec) {
      // לפי שם מנורמל, גם בלי "שדרות"/"רחוב" ובסדר אחר ("שדרות נהר הירדן" = "נהר הירדן")
      const byKey = streetKeys(city, streets);
      for (const k of keys) if ((rec = byKey.get(loose(normalizeText(k))))) break;
      // שם משפחה לבד: "בירנבוים" = "ד"ר נתן בירנבוים", "מעזריטש" = "המגיד ממעזריטש"
      if (!rec) for (const k of keys) if (k && !normalizeText(k).includes(" ") && (rec = byKey.tails.get(loose(normalizeText(k))))) break;
    }
    if (rec) {
      const house = number && rec.h ? rec.h[number] || rec.h[String(parseInt(number, 10))] : null;
      if (house) return { ...pt(house), precision: "house" };
      if (rec.c) return { ...pt(rec.c), precision: "street" };
    }
  }
  const poi = pts.poi || {};
  const poiHit = poi[entry.name] || poi[entry.display];
  if (poiHit) return { ...pt(poiHit), precision: "place" };
  const zone = entry.zone || (city === "בית שמש" ? STREET_TO_ZONE_MAP[entry.name] : null);
  if (zone && BEIT_SHEMESH_ZONES[zone]) {
    const z = BEIT_SHEMESH_ZONES[zone];
    return { lat: z.lat, lng: z.lng, precision: "zone" };
  }
  return null;
}

const keyCache = new Map();
function streetKeys(city, streets) {
  if (keyCache.has(city)) return keyCache.get(city);
  const map = new Map();
  // שם מדויק קודם, וריאציות אחר כך
  for (const [name, rec] of Object.entries(streets)) map.set(loose(normalizeText(name)), rec);
  for (const [name, rec] of Object.entries(streets)) {
    for (const v of variants(name)) {
      const k = loose(normalizeText(v));
      if (!map.has(k)) map.set(k, rec);
    }
  }
  // סוף שם הרחוב, רק כשהוא של רחוב אחד
  const tails = new Map();
  for (const [name, rec] of Object.entries(streets)) {
    const words = normalizeText(name).split(" ");
    if (words.length < 2 || !rec.c || !words.some((t) => TITLE.test(t))) continue;
    let w = words[words.length - 1];
    if (/^מ[א-ת]{4,}$/.test(w) && /^(ה?אדמור|ה?מגיד|ה?רבי?|ה?צדיק)$/.test(words[words.length - 2])) w = w.slice(1);
    if (w.length < 4 || SURNAME_SKIP.test(w)) continue;
    const k = loose(w);
    const had = tails.get(k);
    if (had === undefined) tails.set(k, rec);
    else if (had && Math.hypot(had.c[0] - rec.c[0], had.c[1] - rec.c[1]) > 0.005) tails.set(k, null);
  }
  map.tails = tails;
  keyCache.set(city, map);
  return map;
}

// כל היישובים עם נקודה (לחיפוש לפי מיקום: היישוב הקרוב לנהג)
export function townPoints() {
  return { ...towns(), ...CITY_POINTS };
}

export function cityPoint(city) {
  const p = CITY_POINTS[city] || towns()[city];
  return p ? { lat: p[0], lng: p[1], precision: "city", approx: true } : null;
}

// שכונה בבית שמש לפי נקודה: הקרובה מבין השכונות, עד 1.2 ק"מ
function zoneNear(p) {
  if (!p) return null;
  let best = null;
  for (const key of ["רמה א", "רמה ב", "רמה ג", "רמה ד", "רמה ה", "רמת אברהם", "הקריה החרדית", "העיר הוותיקה"]) {
    const z = BEIT_SHEMESH_ZONES[key];
    const d = Math.hypot((z.lat - p.lat) * 111, (z.lng - p.lng) * 95);
    if (!best || d < best.d) best = { key, d };
  }
  return best && best.d <= 1.2 ? best.key : null;
}

const zoneLabel = (key) => (/^רמה [א-ה]$/.test(key) ? `${key}'` : key === "הקריה החרדית" ? "הקריה" : key);

// ---------- זיהוי בתוך טקסט של עיר אחת ----------

const SEP = "|";
const isNum = (t) => /^\d{1,3}[א-ת]?$/.test(t || "");

/** הטקסט לטוקנים, עם | במקום סימני כיוון והפרדה ("&", ">", "◀️", "-", "/") */
export function tokensOf(text) {
  const marked = String(text || "")
    .replace(/[​-‏‪-‮⁦-⁩﻿]/g, "")
    .replace(/&amp;/g, "&").replace(/&gt;/g, ">")
    .replace(/\s+-+>?\s+|[&>◀▶←→⬅➡\/\\|]+|[-–]{1,2}(?=\s|$)|\n|(?:^|\s)[-–](?=\S)/g, " | ")
    .replace(/[()]/g, " | ");
  return marked.split(/\s+/).flatMap((w) => (w === SEP ? [SEP] : normalizeText(w).split(" "))).filter(Boolean);
}

function matchAt(index, tokens, i) {
  const tok = tokens[i];
  // "משלם" הוא לא מ+"שלם", "למתחייב" הוא לא ל+...
  if (NOISE.has(tok)) return null;
  let best = null;
  for (const prefix of PREFIXES) {
    if (prefix && !tok.startsWith(prefix)) continue;
    const head = tok.slice(prefix.length);
    if (!head) continue;
    const tryList = (list, isLoose) => {
      for (const e of list || []) {
        let ok = true;
        for (let k = 1; k < e.tokens.length; k++) {
          const t = tokens[i + k];
          if (!t || t === SEP || (isLoose ? loose(t) !== loose(e.tokens[k]) : t !== e.tokens[k])) {
            ok = false;
            break;
          }
        }
        if (!ok) continue;
        // שם במילה אחת עם אות יחס: לפחות 3 אותיות ("לבב" הוא לא "בב")
        if (prefix && e.tokens.length === 1 && head.length < 3) continue;
        if (!best || e.tokens.length > best.entry.tokens.length || (e.tokens.length === best.entry.tokens.length && prefix.length < best.prefix.length)) {
          best = { entry: e, prefix, len: e.tokens.length };
        }
      }
    };
    tryList(index.byFirst.get(head), false);
    // כתיב אחר: מחפשים לפי השם כולו בכתיב מקוצר. מילה אחת רק מ-5 אותיות ("אריה" הוא לא "אורה").
    // גם כשנמצא שם קצר יותר: "דוד חזן" הוא הרחוב "דויד חזן", לא "דוד" ועוד מילה
    if (head.length >= 2 && (!best || best.len < 3)) {
      for (let n = 3; n > (best ? best.len : 0); n--) {
        const words = [head, ...tokens.slice(i + 1, i + n)];
        if (words.length < n || words.includes(SEP) || words.some((w) => NOISE.has(w))) continue;
        const e = index.byLoose.get(loose(words.join(" ")));
        if (e && e.tokens.length === n && (n > 1 ? words.join("").length >= 6 : head.length >= 5)) {
          best = { entry: e, prefix, len: n };
          break;
        }
      }
    }
  }
  return best;
}

// תתי שכונות ("ד3", "ג2"), לפי OpenStreetMap
const SUB_ZONES = {
  "רמה ד1": { lat: 31.707, lng: 34.9753 }, "רמה ד2": { lat: 31.712, lng: 34.9657 }, "רמה ד3": { lat: 31.6996, lng: 34.9743 },
  "רמה ד4": { lat: 31.7075, lng: 34.9603 }, "רמה ד5": { lat: 31.7054, lng: 34.9538 },
  "רמה ג1": { lat: 31.7068, lng: 34.9844 }, "רמה ג2": { lat: 31.7039, lng: 34.9947 },
  "רמה ה1": { lat: 31.702, lng: 35.0035 }, "רמה ה2": { lat: 31.698, lng: 34.9914 },
};

// "רמה ד", "רמת ד'", "רמד", "ד3", "לד", "מב", "ד" לבד
function zoneAt(tokens, i, afterSpot) {
  const t = tokens[i];
  const next = tokens[i + 1];
  const edge = (k) => k < 0 || k >= tokens.length || tokens[k] === SEP || /^(ל|מ|עד|אל)$/.test(tokens[k]);
  let m = t.match(/^([ומלב]{0,2})(רמה|רמת|אמה)$/);
  if (m && next && /^[א-ה]\d?$/.test(next)) return { zone: `רמה ${next[0]}`, sub: next[1] || "", prefix: m[1], len: 2 };
  if (m && next === "בית" && tokens[i + 2] === "שמש" && /^[א-ה]\d?$/.test(tokens[i + 3] || "")) return { zone: `רמה ${tokens[i + 3][0]}`, prefix: m[1], len: 4 };
  m = t.match(/^([ומלב]{0,2})רמ([א-ה])(\d?)$/);
  if (m) return { zone: `רמה ${m[2]}`, sub: m[3], prefix: m[1], len: 1 };
  m = t.match(/^([מל]?)([א-ה])(\d?)$/);
  if (m) {
    // אות לבד היא שכונה רק כשהיא עומדת לבד: "ד ל ב", "ד/בן קסמא", "בתוך ד", "מב לד", "קריה ד 70"
    const alone = edge(i - 1) || afterSpot || tokens[i - 1] === "בתוך";
    // "רמה א ד זמן": מילה שאינה כתובת אחרי האות לא מבטלת את השכונה
    const after = edge(i + 1) || NOISE.has(tokens[i + 1]) || zoneLike(tokens[i + 1]) || /^ל/.test(tokens[i + 1] || "") || /^\d+$/.test(tokens[i + 1] || "");
    if (m[1] && !m[3] && ["לא", "מה", "לה"].includes(t) && !edge(i + 1)) return null;
    // "מד' לב' נהר הירדן": אות עם ל אחרי שכונה היא שכונה, גם כשאחריה רחוב
    const afterZone = m[1] === "ל" && zoneLike(tokens[i - 1]);
    if ((alone && after) || (m[1] && after) || afterZone || (m[3] && (alone || after))) return { zone: `רמה ${m[2]}`, sub: m[3], prefix: m[1], len: 1 };
  }
  return null;
}
const zoneLike = (t) => /^[מל]?[א-ה]\d?$/.test(t || "") || /^[מל]?רמ[א-ה]$/.test(t || "");

/**
 * כל המקומות של העיר בטקסט, לפי הסדר, עם מ/ל ומספר בית.
 * גם המילים שלא זוהו, לפי קטעים ("בסר & האדמור מגור": בסר הוא האיסוף, גם בלי שזוהה)
 */
export function spotsIn(text, city, { price = null } = {}) {
  const tokens = tokensOf(text);
  const index = cityIndex(city);
  const spots = [];
  const raw = [[]];
  let seg = 0;
  let pendingRole = null;
  let inside = false;
  let lastEnd = -2;
  const priceCount = price ? tokens.filter((t) => t === String(price)).length : 0;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === SEP) {
      if (raw[seg].length || spots.some((s) => s.seg === seg)) raw[++seg] = [];
      continue;
    }
    if (t === "ל" || t === "עד" || t === "אל") {
      pendingRole = "to";
      if (raw[seg].length || spots.some((s) => s.seg === seg)) raw[++seg] = [];
      continue;
    }
    if (t === "מ") {
      pendingRole = "from";
      continue;
    }
    if (t === "בתוך") {
      inside = true;
      continue;
    }
    const zone = city === "בית שמש" ? zoneAt(tokens, i, lastEnd === i - 1) : null;
    const hit = matchAt(index, tokens, i);
    let spot = null;
    if (hit && (!zone || hit.len > zone.len)) {
      const e = hit.entry;
      let number = "";
      const n = tokens[i + hit.len];
      if (isNum(n) && !/^(ש|שח|שקל|דק|דקות|נפשות|מקומות|ילדים)$/.test(tokens[i + hit.len + 1] || "") && Number(n) <= 400 && !(price && Number(n) === price && priceCount < 2)) number = n;
      const point = pointOf(city, e, number);
      spot = {
        kind: e.kind,
        name: e.name,
        label: number ? `${e.display} ${number}` : e.display,
        number,
        zone: e.zone || null,
        point,
        prefix: hit.prefix,
        len: hit.len + (number ? 1 : 0),
      };
    } else if (zone) {
      const z = SUB_ZONES[`${zone.zone}${zone.sub || ""}`] || BEIT_SHEMESH_ZONES[zone.zone];
      spot = { kind: "zone", name: zone.zone, label: zoneLabel(zone.zone), zone: zone.zone, point: z ? { lat: z.lat, lng: z.lng, precision: "zone" } : null, prefix: zone.prefix, len: zone.len };
    }
    if (!spot) {
      if (!NOISE.has(t) && !/^\d/.test(t) && !/^[א-ת]$/.test(t) && !/^(פ|פנימי)$/.test(t)) {
        // "הגפן להרימון": "ל" צמודה פותחת את היעד גם כשהשמות לא מוכרים
        if (/^ל[א-ת]{3,}/.test(t) && raw[seg].length) raw[++seg] = [t.slice(1)];
        else raw[seg].push(t);
      }
      continue;
    }
    // "ל" צמודה ("לרמה ד") פותחת קטע חדש
    if (/ל/.test(spot.prefix) && (raw[seg].length || spots.some((s) => s.seg === seg))) raw[++seg] = [];
    const role = /מ/.test(spot.prefix) ? "from" : /ל/.test(spot.prefix) ? "to" : pendingRole;
    // שכונה של רחוב בבית שמש, לתצוגה
    if (city === "בית שמש" && spot.kind !== "zone") {
      // רק שכונה ידועה בוודאות (רשימת הרחובות של בית שמש). לפי קרבה למרכז השכונה זה מטעה בגבולות
      const z = spot.zone && BEIT_SHEMESH_ZONES[spot.zone] ? spot.zone : null;
      spot.hood = z && spot.kind === "street" ? zoneLabel(z) : "";
    }
    spots.push({ ...spot, role, inside, at: i, seg });
    pendingRole = null;
    inside = false;
    i += spot.len - 1;
    lastEnd = i;
  }
  spots.raw = raw.map((w) => w.join(" "));
  return spots;
}

// ---------- שורות הנסיעה ----------

const CLEAN_LINE = (raw) => String(raw || "")
  .replace(/[​-‏‪-‮⁦-⁩﻿]/g, "")
  .replace(/[֑-ׇ]/g, "")
  .replace(/&amp;/g, "&").replace(/&gt;/g, ">")
  .replace(/[*_~`]+/g, "")
  .replace(/\s+/g, " ")
  .trim();

// שורה של פסים מפרידה בין הנסיעה לחתימה
const SEPARATOR = /^[^\p{L}\p{N}]{3,}$/u;
// חתימה של תחנה או מפיץ, הוראות בקשה ופרסומת
const SIGNATURE = /(^[◂┃>🔻👨]|ללא פון|לבקש|תחנת(?!\s*(?:ה?רכבת|ה?מרכזית|ה?דלק|ה?אוטובוס|ה?משטרה))|תַּחֲנַת|צירוף|חודשי|\d{4}\*|הפצה|דרייב|ריידאפ|לתייג|אוטוטו|איחוד תחנות|שיתופית|אנש |חסידיש|כוכבית|קבוצה ללא|ᵈʳⁱᵛᵉ|\bPHONE\b|רוצה לקבל|הצטרף)/i;

const LINK_LINE = /(https?:\/\/|\b(?:t|wa)\.me\/|www\.|(^|[\s*_])ב?קישור|לחצ[וי]? כאן|לחץ כאן|לבקשת הנסיעה)/i;

/** שורות הנסיעה עצמה, בלי חתימות, עד הפס הראשון */
export function rideLines(text) {
  const out = [];
  for (const raw of String(text || "").split("\n")) {
    const line = CLEAN_LINE(raw);
    if (!line) continue;
    if (SEPARATOR.test(line)) {
      if (out.length) break;
      continue;
    }
    // שורת קישור ("בקישור 👈 t.me/...", "לחצו כאן לבקשת הנסיעה"): פרט טכני, לא כתובת
    if (LINK_LINE.test(raw) || LINK_LINE.test(line)) continue;
    if (SIGNATURE.test(line) && !isRouteLine(line.replace(/ללא פון.*$/, ""))) continue;
    // "⚜️חסדי יוסף⚜️", "😁 קרליבך 😁": שם עטוף באימוג'י
    if (out.length && /^[^\p{L}\p{N}]/u.test(line) && /[^\p{L}\p{N}.,!?'"״׳)]$/u.test(line)) continue;
    out.push(line.replace(/^[^\p{L}\p{N}]+/u, ""));
    if (out.length >= 7) break;
  }
  return out;
}

// עיר לפי מה שהבוט מזהה. כפר ("שדות מיכה", "צרעה") הוא מקום בפני עצמו, לא "בית שמש"
function cityPlaces(line) {
  const villages = new Map();
  for (const c of load().cities.cities) for (const v of c.surroundingVillages || []) villages.set(normalizeText(v), v);
  return findPlaces(line)
    .filter((p) => p.kind === "alias" || p.kind === "village")
    .map((p) => (p.kind === "village" ? { ...p, city: villages.get(p.phrase) || p.city, village: true } : PARENT_CITY[p.city] ? { ...p, city: PARENT_CITY[p.city], spot: p.city } : p));
}
const TIME = /(?:^|[^\d:])([01]?\d|2[0-3])[:.]([0-5]\d)(?![\d:])/;
const INTERNAL = /(^|\s)(פ|פנימי)(\s|$)/;
const isRouteLine = (line) => {
  const c = cityPlaces(line);
  return c.length >= 2 || (c.length === 1 && (/(?<![\d:.])\d{2,3}(?![\d:])/.test(line) || INTERNAL.test(normalizeText(line))));
};

/** מילים שנשארות בשורה אחרי שמורידים מילות רעש, מספרים ושמות ערים */
function meaningful(line, dropCities = true) {
  const text = CLEAN_LINE(line).replace(/\d+([:.,/-]\d+)*\s*(ש"ח|שח|ש|₪)?/g, " ").replace(/[^\p{L}\s'"״׳]/gu, " ");
  const tokens = normalizeText(text).split(" ");
  const skip = new Set();
  if (dropCities) for (const p of cityPlaces(text)) for (let k = p.start; k <= p.end; k++) skip.add(k);
  return tokens.filter((w, k) => w && !skip.has(k) && !NOISE.has(w) && !/^[א-ת]$/.test(w) && !INTERNAL.test(w));
}

/** הזמן של הנסיעה: שעה, "בעוד 20 דק'", "מיידי", "יש זמן" */
export function rideWhen(text) {
  const lines = rideLines(text).slice(0, 5);
  const joined = normalizeText(lines.join(" "));
  for (const line of lines) {
    const m = line.match(TIME);
    if (m && !/\d{5,}/.test(line)) {
      // "עד 17.00 למסור": משלוח עד שעה, לא נסיעה בשעה
      const until = new RegExp(`(?:^|\\s)עד\\s*${m[1]}[:.]${m[2]}`).test(line);
      return { kind: "at", label: `${until ? "עד " : ""}${m[1].padStart(2, "0")}:${m[2]}` };
    }
  }
  const inMin = lines.map((l) => l.match(/^(?:עוד\s+|בעוד\s+)?(\d{1,2})\s*(?:דק|דקות)/)).find(Boolean);
  if (inMin) return { kind: "in", label: `בעוד ${inMin[1]} דק'` };
  // "יש 15" / "יש 15 דק'" / "עוד 10" / "תוך 20": הנסיעה בעוד כך וכך דקות (לא מיידי)
  // המספר בסוף השורה או עם "דק'", כדי ש"יש 4 נוסעים" לא ייחשב
  // ("תוך" לא: אצל סדרנים "בתוך רמה ד" = פנימי)
  const hasMin = lines.map((l) => normalizeText(l).match(/(?:^|\s)(?:יש|עוד|בעוד)\s+(\d{1,2})(?:\s*(?:דק|דקות|דקה)(?=\s|$)|$)/)).find(Boolean);
  if (hasMin && Number(hasMin[1]) >= 3 && Number(hasMin[1]) <= 90) return { kind: "in", label: `בעוד ${hasMin[1]} דק'` };
  const hasWords = joined.match(/(?:^|\s)(?:יש|עוד|בעוד)\s+(רבע שעה|חצי שעה|שעה)(?=\s|$)/);
  if (hasWords) return { kind: "in", label: `בעוד ${hasWords[1]}` };
  // "נחת" / "בנחת" = לא דחוף, בדרך כלל משלוח שאפשר לעשות כשנוח. גובר על "מיידי" שלא נכתב
  // אבל "נחת עכשיו" / "נוחת שדה" = מטוס נחת, נסיעה מהשדה (דחוף), לא "בנחת"
  const flight = /(?:^|\s)(נחת עכשיו|נוחת|נחתה|נחיתה|לנחות|מטוס|מהמטוס|טיסה|שדה|נתבג)(?:\s|$)/.test(joined);
  if (!flight && /(?:^|\s)(נחת|בנחת)(?:\s|$)/.test(joined)) return { kind: "calm", label: "נחת" };
  // "ביט מיידי" = תשלום מיידי בביט, לא דחיפות
  const urgent = joined.replace(/(?:^|\s)ביט (מיידי|מידי|מידיי|מיידית)(?=\s|$)/g, " ");
  if (/(?:^|\s)(מיידי|מידי|מידיי|מיידית|דחוף|עכשיו)(?:\s|$)/.test(urgent)) return { kind: "now", label: "מיידי" };
  if (/(?:^|\s)זמן קצר(?:\s|$)/.test(joined)) return { kind: "soon", label: "זמן קצר" };
  // "יש זמן" רק כשהסדרן כתב את זה במפורש. "זמן" / "זמנים" לבד = הסדרן מחכה שתכתוב לו תוך כמה דקות תגיע (דחוף)
  if (/(?:^|\s)(יש זמן|יש זמנים|לא דחוף|שלא דחוף|לא לחוץ|שלא לחוץ)(?:\s|$)/.test(joined)) return { kind: "time", label: "יש זמן" };
  if (/(?:^|\s)עד מחר(?:\s|$)/.test(joined)) return { kind: "calm", label: "נחת · עד מחר" };
  if (/(?:^|\s)(זמן|זמנים|זמןן|זמנים\?|זמן\?)(?:\s|$)/.test(joined)) return { kind: "eta", label: "שלח זמן הגעה" };
  // "בחוץ": הנוסע כבר מחכה בחוץ
  if (/(?:^|\s)בחוץ(?:\s|$)/.test(joined)) return { kind: "now", label: "מיידי · בחוץ" };
  if (/(?:^|\s)מחר(?:\s|$)/.test(joined)) return { kind: "later", label: "מחר" };
  // לא כתוב זמן: הנסיעה מיידית
  return lines.length ? { kind: "now", label: "מיידי", implied: true } : null;
}

const SHORT = { "בית שמש": "שמש" };
// קיצורים של יישובים שהבוט לא מכיר
const RAW_TOWNS = { "תלצ": "תל ציון", "גבעז": "גבעת זאב", "קמלאכי": "קריית מלאכי" };
const prettyRaw = (s) => RAW_TOWNS[s] || s;
const MAJOR = ["ירושלים", "בני ברק", "בית שמש"];

/** נקודה של יישוב לפי שם, גם יישוב שאין בבוט */
function townPoint(name) {
  const n = normalizeText(name);
  const all = towns();
  const hit = CITY_POINTS[name] || all[name] || Object.entries(all).find(([k]) => normalizeText(k) === n)?.[1];
  return hit ? { lat: hit[0], lng: hit[1], precision: "city" } : null;
}

/**
 * כל מה שצריך להציג לנהג: מאיזו עיר לאיזו, כתובת איסוף ויעד, נקודה אמיתית וזמן.
 * hint: עיר מתוך שם הקבוצה ("פנימי שמש בלבד") כשאין עיר בטקסט
 */
export function rideAddress(rawText, { hint = "" } = {}) {
  const lines = rideLines(rawText);
  const result = { kind: "", fromCity: "", toCity: "", pickup: null, drop: null, title: "", when: rideWhen(rawText) };

  // שורת המסלול: הראשונה שיש בה עיר
  let routeAt = lines.findIndex(isRouteLine);
  if (routeAt < 0) routeAt = lines.findIndex((l) => cityPlaces(l).length);
  let routeLine = routeAt >= 0 ? lines[routeAt] : "";
  let cities = routeAt >= 0 ? cityPlaces(routeLine) : [];
  // "ירושלים / לצרעה / 180": היעד בשורה הבאה
  if (cities.length === 1 && routeAt + 1 < lines.length && !INTERNAL.test(normalizeText(routeLine))) {
    const nextCities = cityPlaces(lines[routeAt + 1]);
    if (nextCities.length === 1 && nextCities[0].city !== cities[0].city && (nextCities[0].role === "to" || !meaningful(routeLine).length)) {
      routeLine = `${routeLine} ${lines[routeAt + 1]}`;
      cities = cityPlaces(routeLine);
      routeAt++;
    }
  }
  const price = extractPrice(routeLine) || extractPrice(lines.slice(Math.max(routeAt, 0), routeAt + 3).join("\n"));

  // שורות הפרטים: עד הנסיעה הבאה באותה הודעה
  const detail = [];
  for (let k = Math.max(routeAt + 1, 0); k < lines.length && detail.length < 4; k++) {
    if (routeAt >= 0 && isRouteLine(lines[k]) && /(?<![\d:.])\d{2,3}(?![\d:])/.test(lines[k])) break;
    if (!meaningful(lines[k], false).length && !/(^|\s)([א-ה]|רמ[א-ה])(\s|$|['׳])/.test(lines[k])) continue;
    detail.push(lines[k]);
  }

  // מה שנשאר בשורת המסלול אחרי שמות הערים: "שמש ים 170ש לכותל", "ים שמש(ארנה)", "ים שמש 180 פישל"
  const routeTokens = tokensOf(routeLine);
  const normTokens = normalizeText(routeLine).split(" ");
  const cityWords = new Set();
  for (const p of cities) for (let k = p.start; k <= p.end; k++) cityWords.add(normTokens[k]);
  const lastCity = cities.length ? normTokens[cities[cities.length - 1].end] : null;
  const afterCities = [];
  const beforeCities = [];
  let seen = 0;
  for (const t of routeTokens) {
    if (cityWords.has(t)) {
      seen++;
      continue;
    }
    if (t === SEP) continue;
    if (!seen) beforeCities.push(t);
    else afterCities.push(t);
  }
  const routeRest = afterCities.join(" ");

  let from = null;
  let to = null;
  const distinct = cities.filter((p, i) => cities.findIndex((q) => q.city === p.city) === i);
  if (distinct.length >= 2) {
    [from, to] = distinct;
    if (from.role === "to" && to.role !== "to") [from, to] = [to, from];
  } else if (distinct.length === 1) {
    if (distinct[0].role === "to") to = distinct[0];
    else from = distinct[0];
  }
  let fromCity = from?.city || "";
  let toCity = to?.city || "";
  let fromRaw = "";
  let dropFromRoute = null;
  const internalWord = INTERNAL.test(normalizeText(routeLine)) || /(^|\s)בתוך(\s|$)/.test(normalizeText(lines.join(" ")));

  // עיר אחת בשורה, ועוד מקום שהבוט לא מכיר כעיר: "ברקת בב 120", "בב נווה יעקב 430", "בב שניידר 80"
  if (distinct.length === 1 && !internalWord && routeAt >= 0) {
    const restWords = meaningful(afterCities.join(" ").split(/\s\d/)[0]);
    const lead = meaningful(beforeCities.join(" "));
    if (lead.length && lead.length <= 3 && from) {
      fromRaw = lead.join(" ");
      toCity = fromCity;
      fromCity = "";
    } else if (restWords.length && restWords.length <= 3 && from) {
      // מקום בעיר אחרת? ("נווה יעקב" בירושלים)
      const words = restWords.join(" ");
      for (const c of MAJOR) {
        if (c === fromCity) continue;
        const hit = spotsIn(words, c).find((s) => s.kind !== "zone");
        if (hit && hit.label && normalizeText(hit.label).split(" ").length >= restWords.length) {
          toCity = c;
          dropFromRoute = hit;
          break;
        }
      }
      if (!toCity && !spotsIn(words, fromCity).length) {
        const town = townPoint(words);
        dropFromRoute = { label: words, point: town, kind: town ? "town" : "text" };
        toCity = "";
      }
    }
  }
  if (!fromCity && !toCity && !fromRaw && hint) fromCity = hint;
  // בלי עיר בכלל, אבל שכונות של בית שמש ("מרמה ד לדבורה הנביאה")
  if (!fromCity && !toCity && !fromRaw) {
    const bs = spotsIn(lines.slice(0, 4).join("\n"), "בית שמש", { price });
    if (bs.some((s) => s.kind === "zone") || bs.length >= 2) fromCity = "בית שמש";
  }
  const internal = Boolean(fromCity) && !fromRaw && !dropFromRoute && (!toCity || toCity === fromCity);
  result.fromCity = fromCity;
  result.toCity = internal ? fromCity : toCity;
  result.kind = !fromCity && !toCity && !fromRaw && !dropFromRoute ? "" : internal ? "internal" : "intercity";

  if (internal) {
    // אחרי המחיר בשורת המסלול יכול להופיע האיסוף ("ים שמש 180 פישל")
    const textForSpots = routeAt >= 0 ? [routeRest, ...detail].join("\n") : lines.slice(0, 4).join("\n");
    const spots = spotsIn(textForSpots, fromCity, { price });
    let pick = spots.find((s) => s.role !== "to") || null;
    let drop = pick ? spots.find((s) => s.at > pick.at && s.name !== pick.name) || null : spots[0] || null;
    // "רמה ג חגי": שכונה ואחריה רחוב באותו קטע, הרחוב הוא הכתובת
    if (pick && drop && pick.kind === "zone" && drop.kind !== "zone" && drop.seg === pick.seg && drop.role !== "to") {
      pick = { ...drop, hood: pick.label, hoodWritten: true };
      drop = spots.find((s) => s.at > pick.at && s.name !== pick.name) || null;
    }
    // "רמה ב ל רמה ד נהר הירדן": גם ביעד, הרחוב שאחרי השכונה הוא הכתובת
    if (drop && drop.kind === "zone") {
      const street = spots.find((s) => s.at > drop.at && s.seg === drop.seg && s.kind !== "zone");
      if (street) drop = { ...street, hood: drop.label, hoodWritten: true };
    }
    // "בתוך רמה ב / קדושת אהרון": האיסוף ברחוב, בתוך השכונה
    let insideZone = null;
    if (pick?.inside) {
      insideZone = pick;
      const street = spots.find((s) => s.at > pick.at && s.kind !== "zone");
      pick = street ? { ...street, hood: insideZone.label, hoodWritten: false } : pick;
      drop = null;
    }
    // קטע שלא זוהה לפני המקום הראשון: "בסר & האדמור מגור"
    const raws = spots.raw || [];
    if (pick && pick.seg > 0 && raws[0] && !drop) {
      drop = pick;
      pick = { label: raws[0], kind: "text", point: null };
    }
    if (!pick && drop && raws[0] && drop.seg > 0) pick = { label: raws[0], kind: "text", point: null };
    if (pick && !drop && !insideZone) {
      const after = raws.slice((pick.seg ?? 0) + 1).find(Boolean);
      if (after && pick.kind !== "text") drop = { label: after, kind: "text", point: null };
    }
    if (!pick && !drop) {
      const filled = raws.filter(Boolean);
      if (filled[0]) pick = { label: filled[0], kind: "text", point: null };
      if (filled[1]) drop = { label: filled[1], kind: "text", point: null };
    }
    result.pickup = pick ? spotOut(pick) : null;
    result.drop = insideZone ? { label: `בתוך ${insideZone.label}`, inside: true, point: null, precision: "zone" } : drop ? spotOut(drop) : null;
  } else if (result.kind === "intercity") {
    const detailText = [routeRest, ...detail].join("\n");
    // הכתובת בעיר המוצא: השורה שאחרי המסלול. "ל..." היא ביעד
    const pickSpots = fromCity ? spotsIn(detailText, fromCity, { price }).filter((s) => s.role !== "to") : [];
    let pick = pickSpots[0] || null;
    const street = pickSpots.find((s) => s !== pick && s.kind !== "zone" && pick?.kind === "zone" && s.seg === pick.seg);
    if (street) pick = { ...street, hood: pick.label, hoodWritten: true };
    let drop = dropFromRoute;
    if (!drop && toCity) {
      // יעד: מקום עם "ל", או מקום צמוד לעיר היעד בשורת המסלול ("ים(ארנה)")
      const toSpots = spotsIn(detailText, toCity, { price });
      drop = toSpots.find((s) => s.role === "to") || spotsIn(routeRest.replace(/\d.*$/, ""), toCity).find((s) => s.at === 0) || null;
      // "שמש ים להדסה עין כרם": מקום שהבוט מכיר כיעד נפרד
      const sub = cities.find((p) => p.spot && p.city === toCity);
      if (!drop && sub) drop = { label: sub.phrase === normalizeText(sub.spot) ? sub.spot : prettyRaw(sub.phrase), kind: "place", point: cityPoint(sub.spot) };
      if (drop && pick && drop.label === pick.label) drop = null;
    }
    if (fromRaw) {
      const label = RAW_TOWNS[fromRaw] || fromRaw;
      pick = { label, kind: "text", point: townPoint(label) };
    }
    if (!pick && fromCity) {
      // בלי מקום מוכר: המילים עצמן, כמו שהסדרן כתב ("פינס", "איקאה")
      const after = meaningful(routeRest.replace(/^\D*\d{2,3}/, "")).filter((w) => !/^ל/.test(w));
      const first = detail.map((l) => meaningful(l, false)).find((w) => w.length && w.length <= 4 && !/^ל[א-ת]{2,}/.test(w[0]));
      const words = after.length && after.length <= 3 ? after : first;
      if (words) {
        const label = prettyRaw(words.slice(0, 3).join(" "));
        pick = { label, kind: "text", point: townPoint(label) };
      }
    }
    if (!drop) {
      const toWord = normalizeText(routeRest).split(" ").find((w) => /^ל[א-ת]{2,}/.test(w) && !NOISE.has(w.slice(1)) && !NOISE.has(w));
      if (toWord) drop = { label: toWord.slice(1), kind: "text", point: null };
    }
    result.pickup = pick ? spotOut(pick) : null;
    result.drop = drop ? spotOut(drop) : null;
  }

  // תמיד נקודה כשהעיר ידועה
  if (result.pickup && !result.pickup.point && fromCity) result.pickup.point = cityPoint(fromCity), result.pickup.precision = result.pickup.point ? "city" : "text";
  if (!result.pickup && fromCity) result.pickup = { label: "", hood: "", kind: "city", point: cityPoint(fromCity), precision: "city" };
  if (result.drop && !result.drop.point && result.toCity && !result.drop.inside) result.drop.point = cityPoint(result.toCity);

  result.price = price;
  const [a, b] = sidesOf(result);
  result.fromLabel = a;
  result.toLabel = b;
  result.title = a && b ? `${a} ← ${b}` : a || (b ? `← ${b}` : "");
  return result;
}

function spotOut(s) {
  const point = s.point ? { lat: s.point.lat, lng: s.point.lng, precision: s.point.precision || "city" } : null;
  return {
    label: s.label,
    hood: s.hood && s.hood !== s.label ? s.hood : "",
    hoodWritten: Boolean(s.hoodWritten),
    kind: s.kind,
    point,
    precision: point?.precision || "text",
  };
}

const withHood = (s) => (s?.label ? (s.hoodWritten && s.hood ? `${s.label} (${s.hood})` : s.label) : "");
function sidesOf(r) {
  const p = withHood(r.pickup);
  const d = withHood(r.drop);
  if (r.kind === "internal") {
    const head = `פנימי ${SHORT[r.fromCity] || r.fromCity}`;
    if (r.drop?.inside && (!p || d === `בתוך ${p}`)) return [`${head} · ${d}`, ""];
    return [p ? `${head} · ${p}` : head, d];
  }
  if (r.kind === "intercity") {
    const left = r.fromCity ? (p ? `${r.fromCity} · ${p}` : r.fromCity) : p;
    const right = r.toCity ? (d && d !== r.toCity ? `${r.toCity} · ${d}` : r.toCity) : d;
    return [left, right];
  }
  return [p, d];
}

// near-search.js - חיפוש לפי מיקום: כל נסיעה שנקודת האיסוף שלה ברדיוס מהנהג, לא משנה לאן היא נוסעת.
// "סביב חשמונאים 5", "פ ליד מודיעין עילית 8 קמ", "סביבי 10" (אחרי ששלח מיקום בוואטסאפ),
// ומהאפליקציה "סביב 31.92612,35.02213 5" (הכפתור "חפש סביבי" שולח את המיקום פעם אחת, רק כשלוחצים).
import { findPlaces, normalizeText, setNearMatcher } from "./matcher.js";
import { rideAddress, citiesAt, cityPoint, townPoints } from "./driver-app-address.js";
import { detectNeighborhood } from "./geo-helper.js";
import { CITY_POINTS } from "./driver-app-geo.js";

export const DEFAULT_RADIUS_KM = 5;
export const MIN_RADIUS_KM = 1;
export const MAX_RADIUS_KM = 50;
// מיקום ששלח הנהג נשמר לזמן הזה ("סביבי" אחרי סיכת מיקום / חזרה לחיפוש מהמתג באפליקציה)
const LOCATION_TTL_MS = 12 * 60 * 60 * 1000;
// יישוב שבתוכו הנהג נמצא: עד כמה רחוק ממרכז היישוב עוד קוראים לזה בשמו
const TOWN_LABEL_KM = 3;
// חיפוש שזז עם הנהג: הטלפון שולח מיקום לפחות כל 2 דקות. אחרי הזמן הזה בלי עדכון המיקום כבר לא נחשב נכון,
// ולא שולחים נסיעות מהעיר הקודמת
export const LIVE_STALE_MS = 15 * 60 * 1000;
// מיקום גס (אנטנה רחוקה) לא מזיז את החיפוש
const LIVE_MAX_ACCURACY_M = 1000;
// קפיצה שאי אפשר לנסוע: שיבושי GPS "מעבירים" את הטלפון לביירות או לעמאן
const LIVE_MAX_KMH = 200;
const LIVE_JUMP_KM = 3;

/** מרחק בקו אוויר בק"מ */
export function airKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const validPoint = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && lat > 29 && lat < 34 && lng > 34 && lng < 36.5;

// ---------- מיקום אחרון של כל נהג (בזיכרון בלבד) ----------

const lastLocations = new Map();

export function rememberLocation(phone, { lat, lng, label = "" } = {}, now = Date.now()) {
  const key = String(phone || "").replace(/\D/g, "");
  if (!key || !validPoint(lat, lng)) return null;
  const loc = { lat, lng, label: label || nearestTown({ lat, lng })?.name || "", at: now };
  lastLocations.set(key, loc);
  return loc;
}

export function lastLocation(phone, now = Date.now()) {
  const loc = lastLocations.get(String(phone || "").replace(/\D/g, ""));
  return loc && now - loc.at <= LOCATION_TTL_MS ? loc : null;
}

// ---------- מקומות ----------

/** היישוב הקרוב לנקודה (עד 3 ק"מ ממרכזו), או null */
export function nearestTown(point, maxKm = TOWN_LABEL_KM) {
  let best = null;
  for (const [name, p] of Object.entries(townPoints())) {
    const km = airKm(point, { lat: p[0], lng: p[1] });
    if (!best || km < best.km) best = { name, km };
  }
  return best && best.km <= maxKm ? best : null;
}

let townIndex = null;
function townByName(name) {
  if (!townIndex) {
    townIndex = new Map();
    for (const [town, p] of Object.entries(townPoints())) townIndex.set(normalizeText(town).replace(/קריית/g, "קרית"), { name: town, lat: p[0], lng: p[1] });
  }
  return townIndex.get(normalizeText(name).replace(/קריית/g, "קרית")) || null;
}

/** "חשמונאים", "מוע", "רמה ג" -> { name, lat, lng }, או null */
export function placePoint(raw) {
  const text = String(raw || "").trim();
  if (!normalizeText(text)) return null;
  const town = townByName(text);
  if (town) return town;
  const places = findPlaces(text);
  const city = places.find((p) => p.kind === "alias" || p.kind === "village");
  if (city) {
    const p = cityPoint(city.city);
    if (p) return { name: city.city, lat: p.lat, lng: p.lng };
  }
  // שכונה בבית שמש ("רמה ג", "נווה שמיר")
  const hood = detectNeighborhood(text, { aliases: false });
  if (hood?.coords) return { name: hood.zoneName, lat: hood.coords.lat, lng: hood.coords.lng };
  const any = places[0];
  if (any) {
    const p = cityPoint(any.city);
    if (p) return { name: any.city, lat: p.lat, lng: p.lng };
  }
  return null;
}

// ---------- פקודה ----------

const KEYWORD = /^(?:סביבי|סביב|לידי|ליד|רדיוס|ברדיוס|קרוב אלי|קרוב לי|קרוב ל)(?:\s|$)/;
// מילים שאומרות "המיקום שלי" ולא שם של מקום
const HERE_WORDS = new Set(["סביבי", "לידי", "מפה", "מכאן", "ממני", "אלי", "שלי", "המיקום", "מיקום", "שלך", "הנוכחי", "פה", "כאן", "אני", "נמצא", "של"]);

/**
 * פקודת חיפוש לפי מיקום. null = זו לא פקודה כזו.
 * אחרת { search } או { error }.
 * here: המיקום האחרון של הנהג (מסיכת מיקום / מהאפליקציה), ל"סביבי" בלי שם מקום
 */
export function parseNearCommand(rawText, { here = null } = {}) {
  let raw = String(rawText || "").trim();
  // "סביבי בזמן אמת 5": החיפוש זז עם הנהג. צריך את האפליקציה, שתמשיך לשלוח מיקום
  const live = /זמן אמת/.test(raw);
  if (live) raw = raw.replace(/ב?זמן אמת/, " ");
  // נקודה מהאפליקציה: "31.92612,35.02213"
  let point = null;
  const coords = raw.match(/(-?\d{1,2}\.\d{2,})\s*,\s*(-?\d{1,3}\.\d{2,})/);
  if (coords) {
    const lat = Number(coords[1]);
    const lng = Number(coords[2]);
    if (!validPoint(lat, lng)) return { error: "המיקום לא בישראל. נסה שוב." };
    point = { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 };
    raw = raw.replace(coords[0], " ");
  }

  let norm = normalizeText(raw).replace(/^(?:אני\s+)?(?:פנוי|פ|מחפש|מחפשת|חפש|תחפש)\s+/, "").replace(/^(?:נסיעות\s+)?/, "");
  if (!KEYWORD.test(norm) && !(point && /^(?:סביב|ליד|רדיוס)?\s*\d*\s*(?:קמ|קילומטר)?$/.test(norm))) return null;

  // הרדיוס: "5", "5 קמ", "10 קילומטר", "רדיוס 8"
  let radius = DEFAULT_RADIUS_KM;
  const num = norm.match(/(?:^|\s)(\d{1,3})(?:\s*(?:קמ|קילומטר|ק))?(?=\s|$)/);
  if (num) {
    radius = Number(num[1]);
    norm = norm.replace(num[0], " ");
  }
  if (!(radius >= MIN_RADIUS_KM && radius <= MAX_RADIUS_KM)) return { error: `רדיוס אפשרי: ${MIN_RADIUS_KM} עד ${MAX_RADIUS_KM} ק"מ.` };

  if (live) {
    if (!point) return { error: 'חיפוש שזז איתך מפעילים מהאפליקציה: חיפוש, "לפי מיקום", ואז "עקוב אחרי המיקום שלי".' };
    return { search: liveSearch(point, radius) };
  }

  const placeText = norm
    .replace(KEYWORD, " ")
    .replace(/(?:^|\s)(?:קמ|קילומטר|ק|רדיוס|ברדיוס|של|מ|ל|ב)(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const wantsHere = !placeText || placeText.split(" ").every((w) => HERE_WORDS.has(w));

  let center = null;
  if (point) {
    center = { ...point, name: nearestTown(point)?.name || "המיקום שלך" };
  } else if (wantsHere) {
    if (!here) return { error: "needLocation" };
    center = { lat: here.lat, lng: here.lng, name: here.label || nearestTown(here)?.name || "המיקום שלך" };
  } else {
    center = placePoint(placeText);
    if (!center) return { error: `לא מצאתי את המקום "${placeText}". נסה שם של יישוב, למשל: סביב חשמונאים 5` };
  }

  return { search: nearSearch(center, radius) };
}

export function nearSearch({ lat, lng, name }, radiusKm = DEFAULT_RADIUS_KM) {
  const r = Math.round(radiusKm);
  return {
    mode: "near",
    // גם השם וגם פקודה תקינה: אפליקציה ישנה מציגה את origin ושולחת "פנוי " + origin כדי לחפש שוב
    origin: `סביב ${name} ${r} ק"מ`,
    destination: null,
    place: name,
    lat,
    lng,
    radiusKm: r,
    displayText: `📍 ${r} ק"מ סביב ${name} (לכל יעד)`,
  };
}

// ---------- חיפוש שזז עם הנהג ----------

const livePlace = (point) => {
  const cities = citiesAt(point);
  return { cities, place: cities[0] || nearestTown(point)?.name || "" };
};

export function liveSearch(point, radiusKm = DEFAULT_RADIUS_KM, now = Date.now()) {
  const r = Math.round(radiusKm);
  return {
    mode: "near",
    live: true,
    // קבוע, בלי שם המקום: כך תזוזה היא לא "חיפוש חדש" בסטטיסטיקה, והמתג באפליקציה יודע להפעיל אותו שוב
    origin: `סביבי בזמן אמת ${r} ק"מ`,
    destination: null,
    ...livePlace(point),
    lat: point.lat,
    lng: point.lng,
    locatedAt: now,
    radiusKm: r,
    displayText: `📍 ${r} ק"מ סביבי, זז איתי (לכל יעד)`,
  };
}

export const liveOf = (state) => (state?.active ? state.searches?.find((s) => s.mode === "near" && s.live) : null) || null;
export const isLiveStale = (search, now = Date.now()) => now - (Number(search.locatedAt) || 0) > LIVE_STALE_MS;

/**
 * מיקום חדש מהטלפון. מחזיר { search } עם החיפוש המעודכן, או { reason } אם המיקום לא אמין ולא משתמשים בו.
 * at: מתי הטלפון מדד את המיקום (לא מתי הוא הגיע)
 */
export function moveLive(search, { lat, lng, accuracy = 0, at }) {
  if (!validPoint(lat, lng)) return { reason: "outside" };
  if (accuracy > LIVE_MAX_ACCURACY_M) return { reason: "accuracy" };
  if (at < search.locatedAt) return { reason: "old" };
  const km = airKm(search, { lat, lng });
  const hours = Math.max(at - search.locatedAt, 1000) / 3600000;
  if (km > LIVE_JUMP_KM && km / hours > LIVE_MAX_KMH) return { reason: "jump" };
  const point = { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5 };
  return { search: { ...search, ...point, ...livePlace(point), locatedAt: at } };
}

/** פעם אחת לכל הפסקה: נהגים שהמיקום שלהם הפסיק להתעדכן. searches: { טלפון: מצב החיפוש } */
export function createLiveWatch() {
  const told = new Map(); // phone -> locatedAt שכבר דווח
  return (searches, now = Date.now()) => {
    const lost = [];
    for (const [phone, state] of Object.entries(searches)) {
      const live = liveOf(state);
      if (!live || !isLiveStale(live, now)) told.delete(phone);
      else if (told.get(phone) !== live.locatedAt) {
        told.set(phone, live.locatedAt);
        lost.push({ phone, search: live });
      }
    }
    return lost;
  };
}

/** אותו חיפוש לפי מיקום (אותה נקודה בערך ואותו רדיוס) */
export function sameNear(a, b) {
  return !a?.live && !b?.live && a?.mode === "near" && b?.mode === "near" && a.radiusKm === b.radiusKm && airKm(a, b) < 0.3;
}

// ---------- התאמת נסיעה ----------

/** נקודת האיסוף של הנסיעה: { lat, lng, precision, label, city } או null */
export function ridePickup(text) {
  let addr = null;
  try {
    addr = rideAddress(text);
  } catch {}
  const p = addr?.pickup?.point;
  if (p && Number.isFinite(p.lat)) return { lat: p.lat, lng: p.lng, precision: addr.pickup.precision || p.precision || "", label: addr.pickup.label || addr.fromCity || "", city: addr.fromCity || "" };

  // "חשמונאים לשמש 180": יישוב שלא בזיהוי הערים. היישוב הראשון בשורת המסלול שלא מסומן כיעד.
  // ערים מוכרות (CITY_POINTS) בכל מקום בשורה. יישוב קטן רק בתחילת השורה וכשהשורה נראית כמו נסיעה (מחיר או "ל..."):
  // יש יותר מ-2000 יישובים, וחלק מהשמות הם מילים רגילות ("חבר", "שני", "קבועה", "יקום" מתוך "מיקום")
  const line = String(text || "").split("\n").map(normalizeText).find((l) => /[א-ת]/.test(l)) || "";
  const words = line.split(" ");
  const rideLike = /\d/.test(line) || words.slice(1).some((w) => /^ל[א-ת]{2,}/.test(w));
  for (let i = 0; i < words.length; i++) {
    for (let len = Math.min(4, words.length - i); len > 0; len--) {
      const phrase = words.slice(i, i + len).join(" ");
      if (COMMON_WORDS.has(phrase)) continue;
      const bare = /^[מ][א-ת]{2,}/.test(phrase) ? phrase.slice(1) : phrase;
      if (/^ל[א-ת]{2,}/.test(phrase) && !townByName(phrase)) continue;
      const town = townByName(phrase) || (bare !== phrase ? townByName(bare) : null);
      if (!town) continue;
      if (!CITY_POINTS[town.name] && (i > 0 || !rideLike)) continue;
      return { lat: town.lat, lng: town.lng, precision: "city", label: town.name, city: town.name };
    }
  }
  return null;
}

// יישובים ששמם מילה רגילה בהודעות ("רחוב הרצל 5", "שני נוסעים", "מיקום" = מ+יקום)
const COMMON_WORDS = new Set(["רחוב", "שני", "חבר", "קבועה", "מלאה", "יחד", "יעד", "קטנה", "מיקום", "אחד", "זמן", "עצירה", "רגילה", "שקד", "אור", "נוף", "צור", "כרמל", "ניר", "גן", "שדה", "רמות", "מרמות"]);

export function nearVerdict(text, search, now = Date.now()) {
  if (search.live && isLiveStale(search, now)) return { ok: false, reason: "המיקום של הנהג לא מתעדכן (חיפוש בזמן אמת)" };
  const pickup = ridePickup(text);
  if (!pickup) return { ok: false, reason: "לא זוהתה נקודת איסוף (חיפוש לפי מיקום)" };
  const km = airKm(search, pickup);
  const where = pickup.label ? ` (${pickup.label})` : "";
  if (km <= search.radiusKm) return { ok: true, reason: `האיסוף${where} ${km.toFixed(1)} ק"מ מ${search.place || "המיקום"}`, km };
  // "ים שמש 200" בלי רחוב: ידועה רק העיר. נהג שנמצא באותה עיר מקבל, גם רחוק מהמרכז שלה
  if (search.live && pickup.precision === "city" && search.cities?.includes(pickup.city)) {
    return { ok: true, reason: `האיסוף ב${pickup.city}, והנהג בעיר`, km };
  }
  return { ok: false, reason: `האיסוף${where} ${km.toFixed(1)} ק"מ מ${search.place || "המיקום"}, מעבר ל-${search.radiusKm}` };
}

setNearMatcher((text, search) => nearVerdict(text, search));

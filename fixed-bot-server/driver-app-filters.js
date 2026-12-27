// הגדרות הנסיעות של כל נהג. חלות על החיפוש עצמו, כלומר גם על ההתראות בוואטסאפ.
// ברירת המחדל לא מסננת כלום, כך שנהג שלא נגע בהגדרות מקבל בדיוק מה שקיבל קודם.
import { CHEAP_LONG_RIDE, PARCEL, extractPrice, normalizeText } from "./matcher.js";
import { normalizeMobile } from "./driver-app-auth.js";

export const DEFAULT_FILTERS = Object.freeze({
  blockedGroups: [],
  // קבוצות מועדפות: כשאותה נסיעה מגיעה מכמה קבוצות, היא שלך מהמועדפת (ת נשלח שם)
  preferredGroups: [],
  minPrice: 0,
  requirePrice: false,
  deliveries: "all", // all | none | only
  hideVehicles: [],
  hideChildSeat: false,
  hideReceipt: false,
  maxAheadMin: 0,
  blockedWords: [],
  // סדרנים חסומים: לפי מספר (של השולח או שכתוב בנסיעה), ותחנות לפי שם (בנסיעה או בשם השולח)
  blockedDispatchers: [],
  blockedStations: [],
  claimText: "תן",
  // חסימת הודעה חוזרת: אותה נסיעה שוב בתוך כמה דקות לא נשלחת שוב
  dedupeMinutes: 5,
  // אותה נסיעה בטלגרם ובוואטסאפ: נסיעה אחת עם שתי דרכי תפיסה. false = כל מקור מגיע בנפרד
  mergeSources: true,
});

export const DEDUPE_CHOICES = [2, 5, 10, 15, 30];

const word = (body) => new RegExp(`(?<![א-ת0-9])[והבלמ]?(?:${body})(?![א-ת0-9])`);
const DELIVERY = word("משלוח|משלוחים|חבילה|חבילות|חבילת|מעטפה|שליחות");
const CHILD_SEAT = word("בוסטר|סלקל|כסא תינוק|כיסא תינוק|כסא לתינוק|כיסא לתינוק|כסא בטיחות|כיסא בטיחות");
const RECEIPT = new RegExp("(?<![א-ת0-9])(?<!(?:בלי|ללא) )[והב]?(?:קבלה|חשבונית)(?![א-ת0-9])");
export const VEHICLES = {
  station: word("סטיישן"),
  // "מיניק" / "מניק" = מיניוואן בעגה של הקבוצות
  van: word("מיניוואן|מיניואן|מיני וואן|מיני ואן|מיניק|מניק|מינק|מיניקים|רכב גדול|[67] מקומות|[67] מק|[67] נוסעים|שבעה מקומות|שבע מקומות|שישה מקומות"),
  eight: word("8 מקומות|8 מק|8 נוסעים|שמונה מקומות|ויטו"),
  minibus: word("מיניבוס|מיני בוס|טרנזיט|ספרינטר|(?:1\\d|20) מקומות|(?:1\\d|20) מק|(?:1\\d|20) נוסעים"),
};
export const VEHICLE_LABELS = { station: "סטיישן", van: "מיניוואן (6-7 מקומות)", eight: "8 מקומות", minibus: "מיניבוס (10 ומעלה)" };
const VEHICLE_WORDS = {
  station: ["סטיישן"],
  van: ["מיניוואן", "מיניואן", "מיני וואן", "מיני ואן", "מיניק", "מניק", "מינק", "מיניקים", "וואן", "ואן", "6", "7", "6 מקומות", "7 מקומות"],
  eight: ["8", "8 מקומות", "שמונה", "ויטו"],
  minibus: ["מיניבוס", "מיני בוס", "מיניבוסים", "טרנזיט", "ספרינטר", "10", "12", "14", "15", "16", "20", "10 מקומות", "12 מקומות", "14 מקומות", "15 מקומות", "16 מקומות", "20 מקומות"],
};
const BIG_VEHICLES = ["van", "eight", "minibus"];

// פקודת רכב מהבוט: "בלי מיניק", "עם 8", "רק רכב רגיל", "כל הרכבים", "רכב".
// מחזיר { show: true } למצב, או { hide: [...], unhide: [...] }, או null כשזו לא פקודת רכב
export function parseVehicleCommand(norm) {
  const text = String(norm || "").trim();
  if (["רכב", "רכבים", "סוג רכב", "סוגי רכב", "סוגי רכבים", "הרכב שלי"].includes(text)) return { show: true };
  if (["רק רכב רגיל", "רכב רגיל", "יש לי רכב רגיל", "רק רגיל", "בלי רכבים גדולים", "בלי רכב גדול"].includes(text)) {
    return { hide: BIG_VEHICLES, unhide: [] };
  }
  if (["כל הרכבים", "כל סוגי הרכב", "עם כל הרכבים", "כל סוגי הרכבים"].includes(text)) {
    return { hide: [], unhide: Object.keys(VEHICLES) };
  }
  const m = /^(בלי|ללא|הסתר|עם|החזר|הצג)\s+(.+)$/.exec(text);
  if (!m) return null;
  const typeOf = (w) => Object.keys(VEHICLE_WORDS).find((k) => VEHICLE_WORDS[k].includes(w.replace(/^ה/, "").trim()) || VEHICLE_WORDS[k].includes(w.trim()));
  let rest = m[2].replace(/^(?:רכב|רכבים)\s+/, "").replace(/\s+(?:מקומות|מק|נוסעים)(?=\s|$)/g, "");
  let types = typeOf(rest) ? [typeOf(rest)] : rest.split(/\s+ו(?=\S)|\s*,\s*|\s+/).filter(Boolean).map(typeOf);
  if (!types.length || types.some((t) => !t)) return null;
  types = [...new Set(types)];
  return ["בלי", "ללא", "הסתר"].includes(m[1]) ? { hide: types, unhide: [] } : { hide: [], unhide: types };
}

export class FilterError extends Error {}

export function readFilters(saved) {
  return { ...DEFAULT_FILTERS, ...(saved || {}) };
}

export function parseFilters(body, current) {
  const next = readFilters(current);
  const has = (key) => Object.hasOwn(body || {}, key);
  const list = (key, max, length, check = () => true) => {
    const value = body[key];
    if (!Array.isArray(value) || value.length > max || value.some((v) => typeof v !== "string" || !v || v.length > length || !check(v))) {
      throw new FilterError("ההגדרה לא תקינה");
    }
    next[key] = [...new Set(value)];
  };
  const number = (key, max) => {
    const value = Number(body[key]);
    if (!Number.isInteger(value) || value < 0 || value > max) throw new FilterError("המספר לא תקין");
    next[key] = value;
  };

  if (has("blockedGroups")) list("blockedGroups", 1500, 80, (v) => v.endsWith("@g.us") || /^tg:\d+$/.test(v));
  if (has("preferredGroups")) list("preferredGroups", 300, 80, (v) => v.endsWith("@g.us") || /^tg:\d+$/.test(v));
  if (has("hideVehicles")) list("hideVehicles", 4, 20, (v) => Object.hasOwn(VEHICLES, v));
  if (has("blockedWords")) {
    list("blockedWords", 20, 40, (v) => Boolean(normalizeText(v)));
  }
  if (has("blockedDispatchers")) {
    if (!Array.isArray(body.blockedDispatchers)) throw new FilterError("ההגדרה לא תקינה");
    const phones = body.blockedDispatchers.map(normalizeMobile);
    if (phones.length > 300 || phones.some((p) => !p)) throw new FilterError("מספר הסדרן לא תקין");
    next.blockedDispatchers = [...new Set(phones)];
  }
  if (has("blockedStations")) {
    if (!Array.isArray(body.blockedStations)) throw new FilterError("ההגדרה לא תקינה");
    const names = body.blockedStations.map(cleanStation);
    if (names.length > 100 || names.some((v) => !v)) throw new FilterError("שם התחנה לא תקין");
    next.blockedStations = [...new Set(names)];
  }
  if (has("minPrice")) number("minPrice", 5000);
  if (has("maxAheadMin")) number("maxAheadMin", 720);
  for (const key of ["requirePrice", "hideChildSeat", "hideReceipt", "mergeSources"]) {
    if (!has(key)) continue;
    if (typeof body[key] !== "boolean") throw new FilterError("ההגדרה לא תקינה");
    next[key] = body[key];
  }
  if (has("deliveries")) {
    if (!["all", "none", "only"].includes(body.deliveries)) throw new FilterError("ההגדרה לא תקינה");
    next.deliveries = body.deliveries;
  }
  if (has("claimText")) next.claimText = cleanClaimText(body.claimText);
  if (has("dedupeMinutes")) {
    const minutes = Number(body.dedupeMinutes);
    if (!DEDUPE_CHOICES.includes(minutes)) throw new FilterError("ההגדרה לא תקינה");
    next.dedupeMinutes = minutes;
  }
  return next;
}

// שם תחנה לחסימה: 2–40 תווים, לפחות 2 אותיות או ספרות, בלי אימוג'י וסימנים. null = לא תקין
export function cleanStation(value) {
  const name = String(value ?? "").replace(/[^\p{L}\p{N}\s"'׳״.&-]/gu, " ").replace(/\s+/g, " ").trim();
  return name.length <= 40 && normalizeText(name).replace(/\s/g, "").length >= 2 ? name : null;
}

// להשוואת תחנות: "תחנה 8080", "התחנה 8080" ו"תחנת 8080" הם אותה תחנה. מוחזר מרופד ברווחים
export function stationKey(value) {
  return ` ${normalizeText(value)} `.split(" ").map((w) => (/^[והבלמש]?ה?תחנ[הת]$/.test(w) ? "תחנת" : w)).join(" ");
}
export function sameStation(a, b) {
  return stationKey(a) === stationKey(b);
}

// שם של סדרן שנראה כמו תחנה (מספר, "תחנה", "מוניות", "הסעות"...), ולא שם פרטי כמו "דוד",
// שחסימה לפיו הייתה חוסמת גם נסיעות לרחוב "דוד המלך"
export function looksLikeStation(name) {
  const norm = normalizeText(name);
  return /\d/.test(norm) || /(?:^| )[והבלמש]?ה?(?:תחנ[הת]|מוניות|מונית|הסעות|הסעים|טקסי|מוקד|סדרנות|קווים)(?: |$)/.test(norm);
}

// המספרים של הסדרן: מי ששלח, כל מספר נייד שכתוב בנסיעה ("לבקש פה 050..."), וקישורי wa.me
export function dispatcherPhones(text, senderPhone = "") {
  const body = String(text || "");
  const written = body.match(/(?:\+?972[-\s]?|0)5\d[-\s]?\d{3}[-\s]?\d{4}/g) || [];
  const links = [...body.matchAll(/wa\.me\/(\d{11,13})/g)].map((m) => m[1]);
  return [...new Set([senderPhone, ...written, ...links].map(normalizeMobile).filter(Boolean))];
}

export function cleanClaimText(value) {
  const text = String(value ?? "").trim();
  if (!text || text.length > 40 || /[\r\n]|https?:|www\./i.test(text)) throw new FilterError("נוסח הבקשה לא תקין");
  return text;
}

const israelMinutes = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

// דקות עד השעה שכתובה בנסיעה. שעה שעברה בשעות האחרונות נחשבת עכשיו.
export function minutesAhead(text, nowMs) {
  const found = /(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/.exec(text);
  if (!found) return null;
  const [hour, minute] = israelMinutes.format(new Date(nowMs)).split(":").map(Number);
  const diff = (Number(found[1]) * 60 + Number(found[2]) - hour * 60 - minute + 1440) % 1440;
  return diff > 1200 ? 0 : diff;
}

/** מחזיר סיבה לדילוג על הנסיעה, או null */
export function rejectReason(saved, { text, groupJid, senderPhone = "", senderName = "" }, nowMs = Date.now()) {
  const f = readFilters(saved);
  if (f.blockedGroups.includes(groupJid)) return "קבוצה שהנהג כיבה";

  const norm = normalizeText(text);
  const padded = ` ${norm} `;
  if (f.blockedDispatchers.length && dispatcherPhones(text, senderPhone).some((p) => f.blockedDispatchers.includes(p))) return "סדרן שהנהג חסם";
  if (f.blockedStations.length) {
    const where = [stationKey(text), stationKey(senderName)];
    if (f.blockedStations.some((st) => where.some((w) => w.includes(stationKey(st))))) return "תחנה שהנהג חסם";
  }
  if (f.blockedWords.some((w) => padded.includes(` ${normalizeText(w)} `))) return "מילה שהנהג סינן";
  if (f.deliveries !== "all") {
    // "ים בב 80 / שקית": משלוח גם בלי המילה, במחיר נמוך. במחיר של נוסע השקית היא כנראה של הנוסע
    const price = extractPrice(text);
    const delivery = DELIVERY.test(norm) || (PARCEL.test(norm) && Boolean(price) && price <= CHEAP_LONG_RIDE);
    if (f.deliveries === "none" && delivery) return "משלוח";
    if (f.deliveries === "only" && !delivery) return "לא משלוח";
  }
  if (f.hideVehicles.some((key) => VEHICLES[key]?.test(norm))) return "סוג רכב";
  if (f.hideChildSeat && CHILD_SEAT.test(norm)) return "כיסא תינוק";
  if (f.hideReceipt && RECEIPT.test(norm)) return "קבלה";

  if (f.minPrice || f.requirePrice) {
    const price = extractPrice(text);
    if (f.requirePrice && !price) return "בלי מחיר";
    if (f.minPrice && price && price < f.minPrice) return "מתחת למחיר המינימום";
  }
  if (f.maxAheadMin) {
    if (word("מחר|מחרתיים").test(norm)) return "נסיעה עתידית";
    const ahead = minutesAhead(text, nowMs);
    if (ahead !== null && ahead > f.maxAheadMin) return "נסיעה עתידית";
  }
  return null;
}

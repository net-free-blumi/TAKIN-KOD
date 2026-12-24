// פרטי נסיעה לאפליקציה, לפי אותו זיהוי מקומות שמחליט אם הנסיעה מתאימה לנהג.
// parseRideRoute של הרדאר לא מתאים כאן: הוא ממציא מוצא ("שמש ים" = איסוף בירושלים) וקורא שעה כמחיר.
// כשלא בטוח מה המוצא, לא מציגים מסלול ולא שולחים את הנהג בניווט.
import { extractPrice, findPlaces, internalCityOf, normalizeText, stripStationAndLinks } from "./matcher.js";
import { BEIT_SHEMESH_ZONES, detectNeighborhood, generateWazeUrl } from "./geo-helper.js";
import { pickupPoint } from "./driver-app-geo.js";
import { findExtraPlaces } from "./driver-app-places.js";
import { rideAddress, rideLines } from "./driver-app-address.js";

const MAX_CORE_LINES = 4;
const MAX_SPOKEN_WORDS = 8;
// הקראה מפורטת: כתובת, שכונה ויעד. האפליקציה חותכת אחרי 10 מילים
const MAX_DETAIL_WORDS = 10;
// הקראה עם פרטים: עד כ-8 שניות
const MAX_SPEECH_WORDS = 22;
const MAX_FULL_LINES = 3;
// שורה של פסים בלבד ("➖➖➖", "-----", "━━━") מפרידה בין הנסיעה לפרסומת
const SEPARATOR = /^[^\p{L}\p{N}]{3,}$/u;
const NOISE_LINE = /(https?:\/\/|www\.|wa\.me|t\.me|☚|לבקשת הנסיעה|לחצו|יש ללחוץ|קבלו התראות|הצטרפו|📢|📡)/i;

/** הנסיעה עצמה: עד הפס הראשון, בלי קישורים וחתימות, עד 4 שורות */
export function rideCore(text) {
  const lines = [];
  for (const raw of String(text || "").split("\n")) {
    // בלי סימני כיוון, ניקוד והדגשות של טלגרם ("**שמש פנימי**")
    const line = raw
      .replace(/[​-‏‪-‮⁦-⁩﻿]/g, "")
      .replace(/[֑-ׇ]/g, "")
      .replace(/[*_~`]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!line) continue;
    if (SEPARATOR.test(line)) {
      if (lines.length) break;
      continue;
    }
    if (NOISE_LINE.test(line) || !stripStationAndLinks(line).trim()) continue;
    // חתימת תחנה: שורה קצרה עטופה באימוג'י ("💪ביג דרייבר💪"), או שם של מפיץ
    const bare = line.replace(/[^\p{L}\p{N}\s]/gu, " ").trim();
    const wrapped = /^[^\p{L}\p{N}]/u.test(line) && /[^\p{L}\p{N}.,!?'"״׳)]$/u.test(line);
    if (lines.length && ((wrapped && bare.split(/\s+/).length <= 3) || /(דרייבר|דרייבוט|הפצה|תחנת|ריידאפ)/.test(bare))) continue;
    // גם בשורה הראשונה: "💪ביג דרייבר💪" הוא שם תחנה, לא מרכז ביג
    if (!lines.length && wrapped && bare.split(/\s+/).length <= 3 && /(דרייבר|דרייבוט|ריידאפ)/.test(bare)) continue;
    lines.push(line);
    if (lines.length >= MAX_CORE_LINES) break;
  }
  return lines.join("\n");
}

const words = (text, max) => text.split(/\s+/).filter(Boolean).slice(0, max).join(" ");

// בבית שמש כותבים שכונות באות אחת: "ב ל ד'", "מ - ג ל - ב", "רמה ד> ה", "מב לד"
const ZONE = "(?:רמה\\s+[א-ה]|רמ[א-ה]|[א-ה])(?:['׳]|[0-9])?";
const ZONE_PAIR = new RegExp(`(?:^|\\s)מ?\\s*-?\\s*(${ZONE})\\s*(?:ל\\s*-?\\s*|-?>+\\s*|עד\\s+)(${ZONE})(?=$|[\\s,.!])`);
const zoneName = (raw) => `רמה ${raw.replace(/^רמה\s+|^רמ/, "").replace(/['׳0-9]/g, "")}`;

/** שתי שכונות בתוך העיר, או null */
function internalSpots(core, city, places) {
  if (city === "בית שמש") {
    for (const line of core.split("\n")) {
      const m = ZONE_PAIR.exec(line.replace(/[,]/g, " "));
      if (m) {
        const [a, b] = [zoneName(m[1]), zoneName(m[2])];
        if (a !== b) return [a, b];
      }
    }
  }
  const spots = places.filter((p) => p.city === city && p.kind !== "alias").map((p) => p.phrase);
  const distinct = [...new Set(spots)];
  return distinct.length >= 2 ? distinct.slice(0, 2) : null;
}

// מה שמקריאים: רק מאיפה לאיפה, בכמה מילים. "פנימי בית שמש", "בית שמש לירושלים"
// פנימי מפורש: רק המקומות של העיר הזו
function placesOf(core) {
  const declared = internalCityOf(core);
  const all = findPlaces(core);
  return declared && all.some((p) => p.city === declared) ? all.filter((p) => p.city === declared) : all;
}

function spokenRoute(core, from, to, detail = false) {
  const places = placesOf(core);
  // "שמש פנימי" בלי שכונה מזוהה: עדיין פנימי, ובפירוט השכונות לפי האותיות
  if (!from && !to) {
    const cities = [...new Set(places.map((p) => p.city))];
    if (cities.length === 1 && /(^|\s)(פנימי|פ)(\s|$)/.test(core)) from = places[0];
  }
  const internal = (from && to && from.city === to.city) || (from && !to && /(^|\s)(פנימי|פ)(\s|$)/.test(core));
  const spot = (p) => (p.kind === "alias" ? "" : p.phrase);
  if (internal) {
    const city = from.city;
    if (!detail) return `פנימי ${city}`;
    const pair = internalSpots(core, city, places);
    return words(pair ? `פנימי ${city}, ${pair[0]} ל${pair[1]}` : `פנימי ${city}`, MAX_SPOKEN_WORDS + 2);
  }
  if (from && to) {
    if (!detail) return `${from.city} ל${to.city}`;
    return words(`${spot(from) || from.city} ${spot(from) ? from.city : ""} ל${to.city}`.replace(/\s+/g, " "), MAX_SPOKEN_WORDS);
  }
  if (from) return detail && spot(from) ? words(`${spot(from)} ${from.city}`, MAX_SPOKEN_WORDS) : from.city;
  if (to) return `ל${to.city}`;

  // לא ברור מה המוצא: לפי הערים שבהודעה, גם יישובים שהבוט לא מכיר
  const known = placesOf(core).map((p) => ({ city: p.city, role: p.role }));
  const towns = known.length ? known : findExtraPlaces(core);
  const cities = towns.filter((p, i) => i === 0 || p.city !== towns[i - 1].city);
  const distinct = [...new Set(cities.map((p) => p.city))];
  if (distinct.length === 1) {
    return /(^|\s)(פנימי|פ)(\s|$)/.test(core) || towns.length > 1 ? `פנימי ${distinct[0]}` : distinct[0];
  }
  if (distinct.length >= 2) {
    const a = cities.find((p) => p.role === "from") || cities.find((p) => p.role !== "to") || cities[0];
    const b = cities.find((p) => p !== a && p.city !== a.city && p.role !== "from") || cities.find((p) => p.city !== a.city);
    return `${a.city} ל${b.city}`;
  }
  // "מב לד", "רמה ב ל ד": קיצורי שכונות של בית שמש גם בלי שם העיר
  const zones = core.split("\n").map((line) => ZONE_PAIR.exec(line.replace(/[,]/g, " "))).find(Boolean);
  if (zones && /[א-ה]/.test(zones[1]) && (/^רמ|^מ/.test(zones[0].trim()) || /^רמ/.test(zones[1]))) {
    const [a, b] = [zoneName(zones[1]), zoneName(zones[2])];
    if (a !== b) return detail ? `פנימי בית שמש, ${a} ל${b}` : "פנימי בית שמש";
  }
  // בלי מקום מוכר: תחילת השורה הראשונה, בלי מספרים וסימנים
  const first = (core.split("\n")[0] || "").replace(/[0-9]+([:.,/-][0-9]+)*/g, " ").replace(/[^\p{L}\s'"״׳-]/gu, " ");
  return words(first.trim(), 5);
}


// שמות שהם שכונה או מוקד, לא רחוב שאפשר להקריא ככתובת
const NOT_STREET = /^(רמ[א-ה]|רמה|רמת|יש חסד|מתחם|מרכז|קניון|שער|איזור|אזור|אושר|סאן|ביג|הקריה|חפציבה|נווה שמיר|נוה שמיר|העיר|האמוראים|אמוראים|שד האמוראים|שדרות האמוראים|נעימי|הנעימי|צרעה|יער צרעה|הר טוב)/;
const zoneSpoken = (key) => key.replace(/^רמה ([א-ה])$/, "רמה $1");

/** המקום הראשון בבית שמש שמופיע בטקסט, לפי הסדר בטקסט: רחוב, שכונה או מוקד */
export function firstBeitShemeshSpot(text, prefixes = /^[מב][א-ת]{2,}/) {
  const tokens = normalizeText(text).split(" ").filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    // "מריש לקיש", "ברמה ג": בלי אות היחס. ביעד גם "לרמה ב"
    const variants = [tokens[i], prefixes.test(tokens[i]) ? tokens[i].slice(1) : null].filter(Boolean);
    for (const first of variants) {
      const rest = [first, ...tokens.slice(i + 1, i + 5)];
      const found = detectNeighborhood(rest.join(" "), { aliases: false });
      if (!found || !`${rest.join(" ")} `.startsWith(`${normalizeText(found.matchedStreet)} `)) continue;
      const length = normalizeText(found.matchedStreet).split(" ").length;
      const next = tokens[i + length];
      const street = !NOT_STREET.test(found.matchedStreet) && !/\d$/.test(found.matchedStreet) ? found.matchedStreet : "";
      return {
        zone: found.zoneKey,
        coords: found.coords,
        // מספר בית, רק אם הוא צמוד לרחוב ("ריש לקיש 12")
        street: street && next && /^\d{1,3}$/.test(next) ? `${street} ${next}` : street,
      };
    }
  }
  return null;
}

// הצד של האיסוף: הטקסט שלפני היעד. בלי יעד: השורה הראשונה
function pickupSide(core, to) {
  const tokens = normalizeText(core).split(" ").filter(Boolean);
  if (to && to.start > 0) return tokens.slice(0, to.start).join(" ");
  return normalizeText(core.split("\n")[0] || "");
}

// בין-עירוני: הכתובת בבית שמש יכולה להופיע גם אחרי היעד ("שמש ים", ובשורה הבאה הרחוב)
const withoutDestination = (core, to) =>
  normalizeText(core).split(" ").filter(Boolean).filter((_, i) => i < to.start || i > to.end).join(" ");

const dropSide = (core, to) => (to ? normalizeText(core).split(" ").filter(Boolean).slice(to.start).join(" ") : "");

/** הכתובת והשכונה של האיסוף וגם היעד, לפי מה שכתוב בנסיעה */
function rideSpots(core, from, to, places) {
  const city = from?.city || "";
  const internal = Boolean(from && (!to || to.city === city));
  const result = { address: "", hood: "", dest: "", coords: null };
  if (!from) return result;

  if (city === "בית שמש") {
    const pair = internal ? internalSpots(core, city, places) : null;
    const pick = firstBeitShemeshSpot(pickupSide(core, to))
      || (!internal && to ? firstBeitShemeshSpot(withoutDestination(core, to)) : null);
    if (pick) {
      result.address = pick.street;
      result.hood = zoneSpoken(pick.zone);
      result.coords = pick.coords;
    } else if (pair && /^רמה [א-ה]$/.test(pair[0])) {
      result.hood = pair[0];
      const zone = BEIT_SHEMESH_ZONES[pair[0]];
      if (zone) result.coords = { lat: zone.lat, lng: zone.lng };
    }
    if (internal) {
      const drop = to ? firstBeitShemeshSpot(dropSide(core, to), /^[מבל][א-ת]{2,}/) : null;
      result.dest = drop ? drop.street || zoneSpoken(drop.zone) : pair ? pair[1] : "";
      if (result.dest === result.hood && !drop?.street) result.dest = pair && pair[1] !== result.hood ? pair[1] : "";
    }
  } else {
    const before = (p) => !to || p.start < to.start || p === from;
    let local = places.filter((p) => p.city === city && before(p));
    // "ים שמש 150 / רמות": בנסיעה בין ערים השכונה של האיסוף כתובה לרוב בשורה שאחרי שתי הערים
    if (!internal && !local.some((p) => p.kind !== "alias")) local = places.filter((p) => p.city === city && p !== from);
    result.address = local.find((p) => p.kind === "street")?.phrase || "";
    result.hood = local.find((p) => p.kind === "neighborhood")?.phrase || "";
    if (internal && to && to !== from && to.kind !== "alias") {
      // "בב פנימי רבי עקיבא": רחוב בלי "ל" הוא כנראה האיסוף
      if (to.role !== "to" && to.kind === "street" && !result.address) result.address = to.phrase;
      else if (to.role !== "to" && to.kind === "neighborhood" && !result.hood) result.hood = to.phrase;
      else result.dest = to.phrase;
    }
  }
  if (!internal && to) {
    // "לירושלים גאולה": השכונה שאחרי עיר היעד
    const spot = to.kind === "alias"
      ? places.find((p) => p.city === to.city && p.start > to.end && (p.kind === "neighborhood" || p.kind === "street"))
      : to.kind !== "village" ? to : null;
    result.dest = spot ? spot.phrase : "";
  }
  if (result.address === result.hood) result.hood = "";
  return result;
}

// מה שמקריאים במצב המפורט: כתובת, שכונה, ולאן. בלי קבוצה, תחנה, מקור או מילים מיותרות
function spokenDetail(core, from, to, places) {
  if (!from) return spokenRoute(core, from, to, true);
  const spots = rideSpots(core, from, to, places);
  const pickup = [spots.address, spots.hood].filter(Boolean);
  const internal = !to || to.city === from.city;
  let line;
  if (internal) {
    const inner = to || /(^|\s)(פנימי|פ)(\s|$)/.test(core);
    if (!pickup.length && !spots.dest) return spokenRoute(core, from, to, true);
    if (!pickup.length) pickup.push(inner ? `פנימי ${from.city}` : from.city);
    line = spots.dest ? `${pickup.join(", ")}, ל${spots.dest}` : pickup.join(", ");
  } else {
    const target = spots.dest && spots.dest !== to.city ? `ל${to.city} ${spots.dest}` : `ל${to.city}`;
    line = [...pickup, `${from.city} ${target}`].join(", ");
  }
  return words(line, MAX_DETAIL_WORDS).replace(/[\s,]+$/, "");
}

// ---------- הקראה בקול ----------
// שני מצבים: בלי פרטים ("מבית שמש לירושלים") ועם פרטים (איסוף, יעד, זמן ורכב).
// רק מה שהנהג צריך: בלי תחנה, סדרן, "ללא פון", "לבקש פה" ומילים מיותרות.

// אות של שכונה נקראת בשמה: "רמה ד'" = "רמה דלת"
const LETTER = { א: "אלף", ב: "בית", ג: "גימל", ד: "דלת", ה: "הא" };
const spokenLabel = (s) => String(s || "")
  .replace(/(^|\s)(רמה|רמת|גבעה)\s+([א-ה])['׳]?(\d?)(?=$|[\s,.)])/g, (m, pre, w, l, d) => `${pre}${w} ${LETTER[l]}${d ? ` ${d}` : ""}`)
  .replace(/^([א-ה])['׳]?(\d?)$/, (m, l, d) => `${LETTER[l]}${d ? ` ${d}` : ""}`)
  .replace(/["״]/g, "")
  .replace(/['׳]/g, "")
  .replace(/[()]/g, " ")
  .replace(/\s+/g, " ")
  .trim();
const speakCity = (c) => (c === 'נתב"ג' || c === "נתבג" ? "נמל התעופה" : spokenLabel(c));

const WHEN_SPOKEN = {
  at: (w) => `בשעה ${w.label.replace(/^0(\d)/, "$1")}`,
  in: (w) => w.label.replace("דק'", "דקות"),
  now: () => "מיידי",
  soon: () => "בעוד זמן קצר",
  time: () => "יש זמן",
  calm: () => "נחת, לא דחוף",
  eta: () => "מבקש זמן הגעה",
  later: () => "מחר",
};

// פרטים שחשובים לנהג: גודל רכב, נהגת, משלוח, מטען
function rideExtras(text) {
  // רק השורות של הנסיעה הראשונה: עד שורה של נסיעה נוספת (עיר ומחיר)
  const all = rideLines(text).slice(0, 6);
  const first = all.findIndex((l) => findPlaces(l).some((p) => p.kind === "alias"));
  const next = all.findIndex((l, i) => i > first && first >= 0 && findPlaces(l).some((p) => p.kind === "alias") && /(?<![\d:.])\d{2,3}(?![\d:])/.test(l));
  const lines = all.slice(0, next > 0 ? next : all.length).join(" \n ");
  const n = normalizeText(lines);
  const out = [];
  const seats = lines.match(/(?:^|[^\d])([4-9]|1[0-9])\s*(?:מק(?:ומות)?|מושבים|קטן|גדול)(?=$|[^א-ת])/);
  if (seats) out.push(`רכב ${seats[1]} מקומות`);
  else if (/(^|\s)(מיניק|מיניבוס|מיני בוס|ואן)(\s|$)/.test(n)) out.push("מיניבוס");
  if (/(^|\s)(נהגת|נהגות)(\s|$)/.test(n)) out.push("נהגת בלבד");
  // לא "משלוחים": זו חתימה של קבוצות ("נסיעות ומשלוחים")
  if (/(^|\s)(משלוח|חבילה|חבילות|שקית|קרטון|מעטפה|מעטפות|מסירה|למסור)(\s|$)/.test(n)) out.push("משלוח");
  if (/(^|\s)(מטען|מזוודות|מזוודה)(\s|$)/.test(n)) out.push("עם מטען");
  if (/(^|\s)(כסא גלגלים|כיסא גלגלים)(\s|$)/.test(n)) out.push("כסא גלגלים");
  if (/(^|\s)(תינוק|תינוקות|סלקל|כסא תינוק)(\s|$)/.test(n)) out.push("עם תינוק");
  return out;
}

const placeOf = (s) => (s?.label ? [spokenLabel(s.label), s.hood ? spokenLabel(s.hood) : ""].filter(Boolean).join(", ") : "");
const sentence = (parts) => parts.filter(Boolean).join(". ").replace(/\s+/g, " ").trim();

// דחיפות ("מבקש זמן הגעה", "מיידי") מול תזמון ("בשעה 8:30", "בעוד 20 דקות", "יש זמן", "מחר"): כל אחד במתג משלו בהגדרות
const WHEN_GROUP = { eta: "eta", now: "eta", soon: "time", at: "time", in: "time", time: "time", calm: "time", later: "time" };

/**
 * חלקי ההקראה, כדי שהאפליקציה תרכיב לפי ההגדרות של הנהג:
 * title "פנימי בית שמש" (רק בפנימי), route "מנהר הירדן, רמה דלת, לרמה בית" / "מבית שמש לירושלים, נווה יעקב",
 * short בלי כתובות, pickup "איסוף מבן צבי" (בין ערים), when + whenGroup, extras ["רכב 7 מקומות"]
 */
function speechParts(addr, text) {
  const p = addr.pickup;
  const d = addr.drop;
  const out = { title: "", route: "", short: "", pickup: "", when: "", whenGroup: "", extras: rideExtras(text) };
  // "מיידי" שלא נכתב (ברירת המחדל) מוצג בכרטיס אבל לא מוקרא
  if (addr.when && !addr.when.implied && WHEN_SPOKEN[addr.when.kind]) {
    out.when = WHEN_SPOKEN[addr.when.kind](addr.when);
    out.whenGroup = WHEN_GROUP[addr.when.kind] || "time";
  }
  if (addr.kind === "internal") {
    out.title = `פנימי ${speakCity(addr.fromCity)}`;
    const from = placeOf(p);
    const pl = p?.label ? spokenLabel(p.label) : "";
    const dl = d?.label ? spokenLabel(d.label) : "";
    if (d?.inside && (!from || dl === `בתוך ${from}` || dl === `בתוך ${pl}`)) out.route = out.short = dl;
    else if (from || dl) {
      const to = dl ? (d.inside ? dl : `ל${placeOf(d)}`) : "";
      // "מנהר הדן, רמה דלת, לרמה בית": פסיק רק כשיש שכונה באמצע
      out.route = [from ? `מ${from}${p?.hood ? "," : ""}` : "", to].filter(Boolean).join(" ");
      out.short = pl && dl ? `מ${pl} ל${dl}` : pl || (dl ? `ל${dl}` : "");
    }
    return out;
  }
  if (addr.kind === "intercity" && addr.fromCity && addr.toCity) {
    out.short = `מ${speakCity(addr.fromCity)} ל${speakCity(addr.toCity)}`;
    out.route = out.short + (d?.label && d.label !== addr.toCity ? `, ${placeOf(d)}` : "");
    out.pickup = p?.label ? `איסוף מ${placeOf(p)}` : "";
    return out;
  }
  if (addr.kind === "intercity" && addr.fromLabel && addr.toLabel) {
    // יישוב שהבוט לא מכיר: "מברקת לבני ברק"
    out.route = out.short = `מ${spokenLabel(addr.fromLabel)} ל${spokenLabel(addr.toLabel)}`;
    return out;
  }
  return null;
}

// ברירת המחדל של ההגדרות: בלי כותרת "פנימי" (כשיש כתובות), בלי "מבקש זמן הגעה", עם שעה ופרטי רכב
export const SPEECH_DEFAULTS = { title: false, pickup: true, time: true, eta: false, extras: true };

/** ההקראה לפי ההגדרות. אותו חישוב גם באפליקציה (Speech.java), לאפליקציה שלא מקבלת את החלקים */
export function composeSpeech(parts, { detail = true, ...prefs } = {}) {
  if (!parts) return "";
  const on = { ...SPEECH_DEFAULTS, ...prefs };
  const route = detail ? parts.route : parts.short;
  // בלי כתובת בפנימי: הכותרת היא כל המסלול
  const head = parts.title && (on.title || !route) ? parts.title : "";
  const list = [head, route];
  if (detail) {
    if (on.pickup) list.push(parts.pickup);
    if (parts.when && on[parts.whenGroup]) list.push(parts.when);
    if (on.extras) list.push(...parts.extras);
  }
  return words(sentence(list), MAX_SPEECH_WORDS).replace(/[\s,.]+$/, "");
}

/** קישור Waze: לנקודה המדויקת כשיש רחוב או בית, אחרת חיפוש לפי הכתובת והעיר */
function wazeFor(addr) {
  const p = addr.pickup;
  if (!p) return null;
  if (p.point && ["house", "street", "place"].includes(p.precision)) return generateWazeUrl("", "", p.point);
  const label = p.label && p.precision !== "text" ? p.label : p.label && p.kind === "text" ? p.label : "";
  if (!label && !addr.fromCity) return null;
  return generateWazeUrl(label.replace(/['׳]/g, ""), addr.fromCity || "");
}

/**
 * קישור שדרכו תופסים את הנסיעה (בוט של תחנה): wa.me/<מספר>?text=... או t.me/<בוט>?start=...
 * בנסיעה כזו לא כותבים "ת" בקבוצה או בפרטי, אלא לוחצים על הקישור
 */
export function claimLinkOf(rawText) {
  const text = String(rawText || "");
  // קישור "רדאר" של תחנה הוא פרסומת להתראות, לא תפיסה
  const wa = [...text.matchAll(/(?:https?:\/\/)?(?:api\.)?wa\.me\/(\d{9,15})\?text=([^\s]+)/gi)].find((m) => !/^(?:רדאר|radar)$/i.test(decodeText(m[2])));
  if (wa) return `https://wa.me/${wa[1]}?text=${wa[2]}`;
  const tg = text.match(/(?:https?:\/\/)?t\.me\/([A-Za-z0-9_]{3,64}bot)\?start=([A-Za-z0-9_-]{1,64})/i);
  if (tg) return `https://t.me/${tg[1]}?start=${tg[2]}`;
  return null;
}

function decodeText(value) {
  try {
    return decodeURIComponent(value.replace(/\+/g, " ")).trim();
  } catch {
    return value;
  }
}

/** דף בקשת נסיעה של תחנה ("לחצו כאן לבקשת הנסיעה"): bot.station-management-panel.com/r/<קוד>. נפתח בדפדפן */
export function claimPageOf(rawText) {
  const m = String(rawText || "").match(/https:\/\/bot\.station-management-panel\.com\/r\/([A-Za-z0-9-]{3,40})(?![A-Za-z0-9\/-])/);
  return m ? `https://bot.station-management-panel.com/r/${m[1]}` : null;
}

/** קישור שגם אפליקציה ישנה (1.9.13-1.9.14) יודעת לפתוח: וואטסאפ עם טקסט, או /start לבוט טלגרם */
export const oldAppOpens = (url) => /^https:\/\/wa\.me\/\d{9,15}\?text=/.test(url || "") || /^https:\/\/t\.me\/[A-Za-z0-9_]{3,64}bot\?start=[A-Za-z0-9_-]{1,64}$/.test(url || "");

export function describeRoute(fullText, { group = "" } = {}) {
  const raw = describeRouteBase(fullText);
  // "·" מפריד בכותרת, לא נקרא בקול: "מירושלים · הר נוף" -> "מירושלים, הר נוף"
  const voice = (t) => (typeof t === "string" ? t.replace(/\s*·\s*/g, ", ") : t);
  const base = { ...raw, spoken: voice(raw.spoken), spokenDetail: voice(raw.spokenDetail), spokenFull: voice(raw.spokenFull) };
  let addr = null;
  try {
    addr = rideAddress(fullText, { hint: groupCity(group) });
  } catch (err) {
    console.error("rideAddress:", err.message);
  }
  if (!addr || !addr.kind) return { ...base, title: base.from && base.to ? `${base.from} ← ${base.to}` : "" };
  const point = addr.pickup?.point;
  const pickup = point
    ? { lat: point.lat, lng: point.lng, precision: addr.pickup.precision, ...(point.precision === "city" ? { approx: true } : {}) }
    : base.pickup;
  const parts = speechParts(addr, fullText);
  for (const k of ["title", "route", "short", "pickup"]) if (parts) parts[k] = voice(parts[k]);
  const spoken = composeSpeech(parts, { detail: true });
  const short = composeSpeech(parts, { detail: false });
  return {
    ...base,
    // האפליקציה הישנה מציגה "מ ← ל", ולכן גם בהם הכתובת המלאה
    from: addr.fromLabel || base.from,
    to: addr.toLabel || (addr.fromLabel ? "" : base.to),
    title: addr.title,
    kind: addr.kind,
    pickup,
    pickupLabel: addr.pickup?.label || "",
    // העיר של האיסוף לאפליקציה (pickupCity לא נשלח לטלפון)
    pickupTown: addr.fromCity || "",
    pickupHood: addr.pickup?.hood || "",
    dropLabel: addr.drop?.label || "",
    dropHood: addr.drop?.hood || "",
    drop: addr.drop?.point && addr.drop.precision !== "city" ? { lat: addr.drop.point.lat, lng: addr.drop.point.lng, precision: addr.drop.precision } : null,
    when: addr.when ? addr.when.label : "",
    whenKind: addr.when ? addr.when.kind : "",
    whenImplied: Boolean(addr.when?.implied),
    price: base.price || addr.price || null,
    waze: wazeFor(addr) || base.waze,
    pickupCity: addr.fromCity || base.pickupCity,
    dropCity: addr.toCity || base.dropCity,
    spoken: short || base.spoken,
    spokenDetail: spoken || base.spokenDetail,
    // מצב "ההודעה" הישן: עכשיו כמו "עם פרטים", בלי שורות מיותרות
    spokenFull: spoken || base.spokenFull,
    // לאפליקציה 1.9.15 ומעלה: היא מרכיבה את ההקראה לפי מה שהנהג בחר בהגדרות
    speech: parts,
  };
}

// "🌞פנימי שמש בלבד☀️": העיר של הקבוצה, כשבנסיעה עצמה לא כתובה עיר
function groupCity(group) {
  const g = normalizeText(group);
  if (!/(פנימי|פ )/.test(g)) return "";
  const cities = [...new Set(findPlaces(g).filter((p) => p.kind === "alias").map((p) => p.city))];
  return cities.length === 1 ? cities[0] : "";
}

function describeRouteBase(fullText) {
  const text = rideCore(fullText) || String(fullText || "");
  // "פנימי שמש 50 / בתוך הוותיקה / העליה": פנימי מפורש. רחוב בשם של עיר אחרת לא הופך אותה לנסיעה בין ערים
  const places = placesOf(text);
  const starts = places.filter((p) => p.role === "from");
  const ends = places.filter((p) => p.role === "to");

  let from = null;
  let to = null;
  if (starts.length === 1 && ends.length === 1) {
    [from, to] = [starts[0], ends[0]];
  } else if (places.length === 2 && starts.length < 2 && ends.length < 2) {
    // בלי מ/ל הסדר הוא מוצא ואז יעד: "שמש ים"
    from = starts[0] || places.find((p) => p.role !== "to");
    to = places.find((p) => p !== from);
  } else if (!starts.length && places.length > 2) {
    // "שמש ים, גאולה": כמה מקומות באותו יעד הם עדיין שתי ערים
    const runs = places.filter((p, i) => i === 0 || p.city !== places[i - 1].city);
    if (runs.length === 2 && runs[0].role !== "to") [from, to] = runs;
    // "ים שמש 150 / רמות": שתי ערים בשורה הראשונה, ואחריהן שכונה של עיר המוצא
    else if (runs.length === 3 && runs[0].role !== "to" && runs[2].city === runs[0].city && runs[0].kind === "alias" && runs[1].kind === "alias") [from, to] = [runs[0], runs[1]];
    else if (runs.length === 1 && ends.length === 1) {
      // כמה מקומות באותה עיר ("ירושלים פנימי רמות לגילה"): האיסוף הוא המקום המפורט שלפני היעד
      to = ends[0];
      from = places.find((p) => p.start < to.start && p.kind !== "alias") || places.find((p) => p.start < to.start) || null;
      if (!from) to = null;
    }
  } else if (starts.length === 1) {
    from = starts[0];
  } else if (places.length === 1 && !ends.length) {
    from = places[0];
  }

  const sameCity = from && to && from.city === to.city;
  const label = (place) => (sameCity ? place.phrase : place.city);
  const hasRoute = Boolean(from && to && label(from) !== label(to));

  let waze = null;
  if (from) {
    waze = from.kind === "alias" ? generateWazeUrl(from.city, "") : generateWazeUrl(from.phrase, from.city);
  }

  const spots = rideSpots(text, from, to, places);
  return {
    checked: true,
    from: hasRoute ? label(from) : "",
    to: hasRoute ? label(to) : "",
    price: extractPrice(text),
    pickup: pickupPoint(from, spots.coords),
    waze,
    // לרדאר באתר: גם כשרק המוצא ידוע
    pickupCity: from?.city || "",
    pickupPhrase: from?.phrase || "",
    dropCity: to?.city || "",
    dropPhrase: to?.phrase || "",
    // להקראה: קצר מאוד, ובפירוט גם השכונות
    spoken: spokenRoute(text, from, to, false),
    spokenDetail: spokenDetail(text, from, to, places),
    spokenFull: spokenMessage(text),
  };
}

// "ההודעה": רק שורות הנסיעה, בלי מספרים, קישורים, סימנים וחתימות. עד 15 מילים
function spokenMessage(core) {
  const lines = core.split("\n").slice(0, MAX_FULL_LINES)
    .map((line) => line
      .replace(/(https?:\/\/|www\.)\S+/gi, " ")
      .replace(/[0-9]+([:.,/-][0-9]+)*/g, " ")
      .replace(/(^|\s)(ש"?ח|ש|₪|שח)(?=\s|$)/g, " ")
      .replace(/[^\p{L}\s'"״׳-]/gu, " ")
      .replace(/(^|\s)-+(?=\s|$)/g, " ")
      .replace(/\s+/g, " ")
      .trim())
    .filter((line) => line.length > 1);
  return words(lines.join(", "), 15).replace(/[\s,]+$/, "");
}

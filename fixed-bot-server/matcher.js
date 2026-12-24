// matcher.js - מנוע זיהוי מקומות, פענוח פקודות וסינון נסיעות מתקדם
// תומך בבדיקה מחמירה של פנימי מול חיצוני, זיהוי שכונות ומושבים, ופענוח קיצורי דרייבר

import { readFileSync } from "node:fs";
import { cleanPhone, isLid } from "./users-manager.js";

const STRICT_DIRECTION = true;
const DEFAULT_CITY = "בית שמש";
const PREFIX_LETTERS = new Set("בלמהוכש");

// דירוג עוצמת התאמה: כינוי עיר חזק משכונה, ושכונה חזקה מרחוב
const KIND_RANK = { street: 1, village: 2, neighborhood: 3, alias: 4 };

// חיפוש לפי מיקום (mode "near"): הבדיקה ב-near-search.js, שנרשם כאן כשהוא נטען (בלי ייבוא מעגלי)
let nearMatcher = null;
export function setNearMatcher(fn) {
  nearMatcher = typeof fn === "function" ? fn : null;
}

// מילים נפוצות בהודעות נסיעה שאסור לזהות בטעות כרחובות/מקומות
const GENERIC_EXCLUDE_WORDS = new Set([
  "זמן", "זמנים", "מידי", "מיידי", "בחוץ", "ביט", "העברה", "מזומן", "דקות", "דק", "שעות",
  "שעה", "שקית", "משלוח", "נהג", "נהגת", "ספיישל", "סיינה", "מיניק", "טנדר", "מקומות",
  "נחת", "קצר", "פתיחה", "באישי", "לקוח", "לקוחה", "לבקש", "במספר", "טלפון", "הפצה",
  "צמצם", "צמצום", "פנימי", "פ", "קבוצה", "מרכזי", "הודעה", "בדיקה", "שלום", "היום", "מחר"
]);

// רחובות שהם גם שמות של אנשים ("ראובן" הסדרן): רחוב במילה אחת כזו לא נחשב מקום
const PERSON_NAME_STREETS = new Set([
  "ראובן", "שמעון", "לוי", "יששכר", "זבולון", "נפתלי", "אשר", "בנימין", "יוסף", "משה", "אהרן", "אהרון",
  "דוד", "יעקב", "יצחק", "אברהם", "שלמה", "מיכאל", "מאיר", "חיים", "שמואל", "אליהו", "יהושע", "נחמיה",
]);

// מהמאגר הארצי: שמות שהם מילים רגילות בהודעות נסיעה, לא מקומות (נבדק מול נסיעות אמיתיות)
const IL_SKIP = new Set(["נווה", "חמד", "חזון", "מגדל", "ברק", "רחוב", "סגולה", "מצפה", "דפנה", "גשר", "שני", "יובל", "מסילות", "עלי", "אזור", "גנים", "דולב", "נחלים", "ברקת", "דן", "תפרח", "זוהר", "אמונים", "מעגלים", "ספיר", "תובל", "אומן", "נועם", "פתחיה", "תירוש", "אורה", "חגי", "מצליח", "רימונים", "אלון", "כנות", "כרמל", "ניצן", "עטרת", "רווחה", "אחיה", "ברכה", "דבורה", "רועי", "חבר", "מנוחה", "עזר", "אילות", "אלמוג", "יגל", "יקום", "לפיד", "רעים", "אומץ", "ארגמן", "גבולות", "דביר", "דור", "זמר", "טנא", "יונתן", "ירחיב", "לוטם", "לשם", "משואה", "משמרות", "עופר", "שורש", "שקף", "רקפת", "אדירים", "איתן", "אמציה", "אפק", "גבע", "גבעות", "גבעתי", "גלגל", "המעפיל", "חירות", "חצב", "טירה", "לבנים", "מגן", "מולדת", "מורשת", "מזור", "מלאה", "נופים", "נורית", "נעלה", "סולם", "עדי", "עומר", "עידן", "ערוגות", "קלע", "רביד", "שחר", "שירה", "שלווה", "שפר", "שריגים", "קשת", "נצר", "הדר", "תקומה", "ישע", "שובה", "בטחה", "אחוזה", "אביעזר", "נוב", "מבטחים", "מסלול", "שדה", "כוכב", "יבול", "טללים", "פדיה", "קדמה", "רנן", "תלמי", "נטע", "אודם", "מיתר", "עמיחי", "חוסן", "זמרת", "גאולים", "הודיה", "ניר", "אלומה", "אמנון", "אורות", "הושעיה", "אמירים", "בניה", "גילת", "גיתית", "חמדיה", "טל", "כפר", "מבוא", "נחם", "נחשולים", "עמיעד", "צרופה", "רגבה", "שואבה", "שדות", "שומרה", "שלוחות", "תלמים", "בית", "זית", "אבטליון", "אבשלום", "אורים", "איתנים", "אלישיב", "ברוש", "ברקאי", "ברקן", "דליה", "דלתון", "הרדוף", "לחי", "לפידות", "מתתיהו", "נילי", "ניצנים", "ציפורי", "צפרירים", "קורנית", "רביבים", "שיזף", "שמיר", "מסעדה", "מגשימים"]);
// שם במילה אחת שהוא שם רחוב ב-6 ערים ומעלה הוא כמעט תמיד מילה רגילה. אלה יישובים אמיתיים שנשארים
const IL_KEEP = new Set(["יצהר", "קיסריה", "נגבה", "חברון"]);
// שכונה / רחוב בשם כללי: לא מקום מסוים ("בית חולים", "מרכז מסחרי", "אזור תעשיה")
const IL_GENERIC = /^(?:בית חולים|בית ספר|בית כנסת|מרכז|אזור|אז|אזה|אזהת|תחנה|תחנת|קניון|כיכר|ככר|צומת|מחלף|כביש|גן|פארק|שוק|מתחם|רחוב|שכונה|שיכון)(?:\s|$)/;
// ערים שמקבלות מהמאגר הארצי גם שכונות ורחובות
// רחובות מהמאגר הארצי רק בערים האלה (בשאר הערים שמות רחובות על שם רבנים ואישים מתנגשים עם נסיעות בערים אחרות)
const IL_STREET_CITIES = new Set(["בית שמש", "ירושלים", "בני ברק"]);
const IL_DETAIL_CITIES = new Set(["בית שמש", "ירושלים", "בני ברק", "מודיעין עילית", "ביתר עילית", "אלעד", "אשדוד", "צפת", "טבריה", "מירון", "רכסים", "עמנואל", "חריש", "נתיבות", "אופקים", "קריית גת", "אשקלון"]);

const NO_PREFIX_WORDS = new Set([
  "מספר", "במספר", "למספר", "המספר", "ממספר", "שמספר", "מספרים", "במספרים", "המספרים", "למספרים",
  "משמש", "משמשת", "המשמש",
]);

export function normalizeText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[֑-ׇ]/g, "")
    .replace(/["'`´׳״“”‘’]/g, "")
    .replace(/[^א-ת0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// הודעה בקבוצת נסיעות שהיא לא נסיעה: חדשות, תאונות, מודעות דירה ועבודה, שאלות ושיחה, רשימות קהילה.
// נסיעה אמיתית קצרה: "שמש ים 180" / "פ שמש 50". מחזיר סיבה, או null כשזו יכולה להיות נסיעה
const NON_RIDE_WORDS = /(?:להשכרה|למכירה|להשכיר|דירת\s*\d|\d\s*חדרים|חדרים|מ"ר|מ״ר|תאונ[הת]|הוזנק|פצוע|נפגע|נפצע|הלווי[הת]|נפטר|ברוך דיין|תהילים|מלגו?ת|משרה|דרושים|דרוש\/ה|קורס|מבצע|הנחה של|קנס|מד"א|מד״א|איחוד הצלה|כונני|זק"א|זק״א|חדשות|שיעור תורה|לרפואת|לעילוי נשמת|מזל טוב|הזמנה לחתונה|שמחת|אירוסין|בר מצו|ברית מילה|מישהו יודע|למישהו יש|מה הכתובת|יש למישהו|מחפש דירה|מחפשת דירה|השכרה)/;
// נהג שמציע את עצמו: "חוזר ריק", "חזרה ריק", "ריק מי צריך"
const DRIVER_OFFER = /(?:^|\s)(?:חוזר|חוזרת|חוזרים|חזרה|נוסע|נוסעת|יוצא|יוצאת)\s+(?:ריק|ריקה|ריקים)(?:\s|$)|(?:^|\s)(?:ריק|ריקה)\s+מי\s+צריך/;
// פרסומת לתחנה / קבוצה בתשלום ("מחפשים תחנה?", "דמי הצטרפות 50 ₪ לחודש", "נא לא ללחוץ על הקישור").
// כל סימן לבד יכול להופיע גם בנסיעה אמיתית, לכן חוסמים רק כשיש כמה סימנים יחד
const AD_SIGNALS = [
  /הצטרפות|להצטרף|נצרף|נצרפך|דמי\s*הצטרפות/,
  /לחודש|חודשי(?!\s*ב?עדיפות)|מנוי/,
  /מחפשים\s*תחנה|תחנה\s*ש?עובדת|קבוצת\s*התחנה|לתחנה\s*שלנו/,
  /נא\s*לא\s*ללחוץ|אל\s*תלחצו/,
  /רווח\s*נטו|תחזירו\s*את|ים\s*עבודה|שפע\s*של\s*עבודה|זמני\s*יובש/,
  /נהגים\s*יקרים|שימו\s*לב/,
  /בהתחייבות|התחייבות\s*ל/,
  /היתרון\s*(?:הגדול\s*)?שלנו|אצלנו\s*יש/,
];
export function promoReason(text) {
  const raw = String(text || "");
  const score = AD_SIGNALS.filter((re) => re.test(raw)).length;
  const bullets = (raw.match(/✅|✔️|☑️/g) || []).length;
  if (score >= 3 || (score >= 2 && bullets >= 2)) return "פרסומת לתחנה / קבוצה, לא נסיעה";
  return null;
}

// הודעה "חופרת": נסיעה אמיתית בנויה משורות קצרות (עיר, מחיר, רחוב, זמן). פרסומת / אזהרה / הודעת תחנה
// בנויה מכמה משפטים ארוכים. נבדק מול 1,351 נסיעות אמיתיות: אף אחת לא הגיעה ל-3 שורות ארוכות (7+ מילים) ו-25 מילים
const LONG_LINE_WORDS = 7;
export function chattyReason(text) {
  const clean = String(text || "")
    .replace(/(?:https?:\/\/|www\.|wa\.me\/|t\.me\/)\S+/gi, " ")
    .replace(/(?:\+?972|0)[-\s]?5\d[-\s]?\d{1,3}[-\s]?\d{3,4}[-\s]?\d{0,4}/g, " ")
    .replace(/[*_~‎‏‌]/g, "");
  const lines = clean.split("\n").map((l) => l.trim()).filter((l) => /[א-ת]/.test(l));
  const wordsIn = (l) => l.split(/\s+/).filter((w) => /[א-ת0-9]/.test(w)).length;
  const words = lines.reduce((n, l) => n + wordsIn(l), 0);
  const longLines = lines.filter((l) => wordsIn(l) >= LONG_LINE_WORDS).length;
  if (longLines >= 3 && words >= 25) return "הודעה ארוכה של משפטים (פרסומת / הודעה כללית), לא נסיעה";
  return null;
}

export function nonRideReason(text) {
  const raw = String(text || "");
  const promo = promoReason(raw) || chattyReason(raw);
  if (promo) return promo;
  const lines = raw.split("\n").map((l) => l.trim()).filter((l) => /[א-ת]/.test(l));
  if (!lines.length) return null;
  const first = normalizeText(lines[0]).replace(/^\d{1,2}\s\d{2}\s/, "");
  const words = first.split(" ").filter(Boolean);
  // שורה ראשונה ארוכה כמו משפט, בלי מחיר: לא נסיעה
  if (words.length > 11 && !/(?<!\d)\d{2,3}(?!\d)/.test(first)) return "משפט ארוך ולא נסיעה";
  const head = lines.slice(0, 4).join("\n");
  if (NON_RIDE_WORDS.test(head)) return "חדשות / מודעה / שאלה, לא נסיעה";
  // נהג שמודיע שהוא פנוי / חוזר ריק ("פנוי שמש ים", "חוזר ריק ים שמש"): לא נסיעה, אלא נהג שמחפש נסיעה
  if (/^(?:נהג\s+|נהגת\s+)?(?:פנוי|פנויה)(?:\s|$)/.test(first) || DRIVER_OFFER.test(head)) return "נהג פנוי / חוזר ריק, לא נסיעה";
  // עדכון על נסיעה קודמת ("בוטל שמש ים", "נסגר", "נהג שהיה בשמש ים 170 שיחזור אלי"), בהודעה קצרה
  if (lines.length <= 2 && (/^(?:בוטל|בוטלה|מבוטל|מבוטלת|התבטל|התבטלה|נסגר|נסגרה|נלקח|נלקחה)(?:\s|$)/.test(first) || /^(?:ה?נהג|ה?נהגת)\s+ש(?:היה|הייתה|לקח|לקחה|דיבר|דיברה|הביא|הביאה|נסע|נסעה)(?:\s|$)/.test(first))) return "עדכון על נסיעה קודמת, לא נסיעה";
  // שאלה בשורה הראשונה, בלי מחיר בכל ההודעה ובלי "נהג" ("פנימי פסגז יש נהג?" כן נסיעה)
  const hasPrice = /(?<![\d:.])\d{2,4}(?![\d:.])/.test(raw.replace(/(?:\+?972|0)[-\s]?5\d[-\s]?\d{3}[-\s]?\d{4}/g, " "));
  if (/\?\s*$/.test(lines[0]) && words.length > 3 && !hasPrice && !/נהג/.test(lines[0])) return "שאלה, לא נסיעה";
  return null;
}

// חילוץ מחיר נסיעה לצורך סינון מחירים חריגים
export function extractPrice(text) {
  // "ים (ישא ברכה 22) בב 250": מספר בסוגריים הוא כתובת, אם יש מחיר מחוץ להם
  const outside = String(text || "").replace(/\([^()\n]*\)/g, " ");
  return (outside !== String(text || "") && priceIn(outside)) || priceIn(text);
}

function priceIn(text) {
  const cleaned = String(text || "")
    .replace(/(?:https?:\/\/|www\.|chat\.whatsapp\.com\/|wa\.me\/|waze\.com\/|maps\.app\.goo\.gl\/|goo\.gl\/)[^\s]+/gi, " ")
    .replace(/(?:\+?972|0)[-\s]?5\d[-\s]?\d{3}[-\s]?\d{4}/g, " ")
    .replace(/\b\d{1,2}[:.]\d{2}\b/g, " ")
    .replace(/\d{6,}/g, " ");

  const withCurrency = cleaned.match(/(?<!\d)(\d{2,3})(?!\d)\s*(?:₪|שח|ש"ח|שקל|ש(?!\w))/);
  if (withCurrency && +withCurrency[1] >= 20) return +withCurrency[1];

  const re = /(?<!\d)(\d{2,3})(?!\d)(\s*(?:דק|דקות|דקה|שעות|שעה|קמ|ק"מ|km))?/gi;
  let m;
  while ((m = re.exec(cleaned))) {
    if (m[2]) continue;
    if (/שעה\s*$/.test(cleaned.slice(Math.max(0, m.index - 6), m.index))) continue;
    if (+m[1] >= 20) return +m[1];
  }
  return null;
}

// "ים בב 80 משלוח": מחיר נמוך לעיר רחוקה הוא תקין כשכתוב שזה משלוח (החלטת מוישי, 24.12.2026)
export const CHEAP_LONG_RIDE = 110;
export const PARCEL = /(?:^|\s)[והבלמ]?(?:משלוח|משלוחון|חבילה|חבילות|חבילת|מעטפה|מעטפות|שקית|שקיות|קרטון|קרטונים)(?=\s|$)/;

// זיהוי מסלול בינעירוני מרוחק (למשל ירושלים-גוש דן או חיפה-מרכז) למניעת זיהוי שגוי של נסיעות מקומיות זולות
export function isDistantRoute(from, to) {
  if (!from || !to || from === to) return false;
  const majorCities = new Set(["ירושלים", "בני ברק", "תל אביב", "חיפה", "טבריה", "צפת", "אשדוד", "באר שבע", "נתניה"]);
  if (majorCities.has(from) && majorCities.has(to)) {
    if ((from === "בני ברק" && to === "תל אביב") || (from === "תל אביב" && to === "בני ברק")) return false;
    if ((from === "צפת" && to === "מירון") || (from === "מירון" && to === "צפת")) return false;
    return true;
  }
  return false;
}

// בדיקה האם יש הצהרת פנימי מפורשת ספציפית לעיר הבית (מונע הרמטית ערבוב בין ערים!)
export function isExplicitInternal(text, home = "בית שמש") {
  const norm = normalizeText(text);

  // זיהוי הצהרות פנימי מפורשות של ערים מרכזיות
  const hasShemeshInternal =
    /(^|\s)(?:פנימי\s+שמש|שמש\s+פנימי|פ\s+שמש|שמש\s+פ|פנימי\s+בש|בש\s+פנימי|פ\s+בש|בש\s+פ|פנימי\s+בית\s+שמש|בית\s+שמש\s+פנימי)(\s|$)/i.test(norm) ||
    /^(?:פ|פנימי)\s+(?:בית\s+)?שמש(?:\s|$)/i.test(norm);

  const hasJerusalemInternal =
    /(^|\s)(?:פנימי\s+ים|ים\s+פנימי|פ\s+ים|ים\s+פ|פנימי\s+ירושלים|ירושלים\s+פנימי)(\s|$)/i.test(norm) ||
    /^(?:פ|פנימי)\s+(?:ירושלים|ים)(?:\s|$)/i.test(norm);

  const hasBneiBrakInternal =
    /(^|\s)(?:פנימי\s+בב|בב\s+פנימי|פ\s+בב|בב\s+פ|פנימי\s+בני\s+ברק|בני\s+ברק\s+פנימי)(\s|$)/i.test(norm) ||
    /^(?:פ|פנימי)\s+(?:בני\s+ברק|בב)(?:\s|$)/i.test(norm);

  const hasModiinInternal =
    /(^|\s)(?:פנימי\s+ספר|ספר\s+פנימי|פ\s+ספר|ספר\s+פ|פנימי\s+מודיעין\s+עילית)(\s|$)/i.test(norm) ||
    /^(?:פ|פנימי)\s+(?:ספר|קרית\s+ספר|מודיעין\s+עילית)(?:\s|$)/i.test(norm);

  const hasBeitarInternal =
    /(^|\s)(?:פנימי\s+ביתר|ביתר\s+פנימי|פ\s+ביתר|ביתר\s+פ)(\s|$)/i.test(norm) ||
    /^(?:פ|פנימי)\s+ביתר(?:\s|$)/i.test(norm);

  if (home === "בית שמש") return hasShemeshInternal;
  if (home === "ירושלים") return hasJerusalemInternal;
  if (home === "בני ברק") return hasBneiBrakInternal;
  if (home === "מודיעין עילית") return hasModiinInternal;
  if (home === "ביתר עילית") return hasBeitarInternal;

  // אם זו עיר אחרת (כגון צפת, מירון, טבריה וכו') ובהודעה יש פנימי מפורש של עיר אחרת – זה נפסל מיידית!
  if (hasShemeshInternal || hasJerusalemInternal || hasBneiBrakInternal || hasModiinInternal || hasBeitarInternal) {
    return false;
  }

  if (home === "מירון") {
    return (
      /(^|\s)(?:פנימי\s+מירון|מירון\s+פנימי|פ\s+מירון|מירון\s+פ)(\s|$)/i.test(norm) ||
      /^(?:פ|פנימי)\s+מירון(?:\s|$)/i.test(norm)
    );
  }

  if (home === "צפת") {
    return (
      /(^|\s)(?:פנימי\s+צפת|צפת\s+פנימי|פ\s+צפת|צפת\s+פ)(\s|$)/i.test(norm) ||
      /^(?:פ|פנימי)\s+צפת(?:\s|$)/i.test(norm)
    );
  }

  // בדיקה גנרית לכל עיר אחרת: דורש ששם העיר עצמה יופיע יחד עם המילה פנימי
  const homeNorm = normalizeText(home);
  const re = new RegExp(`(^|\\s)(?:פנימי\\s+${homeNorm}|${homeNorm}\\s+פנימי|פ\\s+${homeNorm}|${homeNorm}\\s+פ)(\\s|$)`, "i");
  return re.test(norm);
}

// סינון שורות חתימת תחנה וקישורים (למשל "⛔אור החיים🏅⛔ללא פון🏅" או "🎩8080*🎩")
// כדי ששם תחנת המוניות לא יזוהה בטעות כעיר או רחוב של הנסיעה
export function stripStationAndLinks(text) {
  return String(text || "")
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return false;
      if (/^(?:⛔|🎩|🏆|🎖️|🏅|👑|⭐️|🌟).*?(?:⛔|🎩|🏆|🎖️|🏅|👑|⭐️|🌟|פון)/.test(trimmed)) return false;
      // "פ"ת ת"א 120 ללא פון": שורת נסיעה עם מחיר נשארת. רק חתימת תחנה (בלי מחיר) נמחקת
      if (/ללא\s+פון|לתחנת\s+|כוכבית\s+שמונת|8080\*/.test(trimmed) && !/(?<![\d*])\d{2,3}(?![\d*])/.test(trimmed)) return false;
      if (/^(?:ווצאפ|טלגרם|וואטסאפ|לינק|קישור)\s*☚/i.test(trimmed)) return false;
      if (/(?:wa\.me|t\.me|chat\.whatsapp\.com)/i.test(trimmed)) return false;
      return true;
    })
    .join("\n");
}

// תארים שיורדים משם רחוב: "ירמיהו הנביא" = "ירמיהו"
const LOCAL_TITLES = new Set(["רחוב", "שדרות", "שד", "סמטת", "הנביא", "הנביאה", "הרב", "רבי", "רבנו", "רבינו", "האדמור", "המגיד"]);

// ---------- קיצורים של נסיעה פנימית בלי שם העיר ----------
// ביתר: "לוי 31 לאי 25", "קניג לבי 30", "מוצפי לסי 25". אי / בי / סי = גבעה א / ב / ג
const BEITAR_HILL = /(?:^|\s)[לבמ](?:אי{1,2}|בי{1,2}|סי{1,2})(?=\s|$)/;
const BEITAR_NAMES = /(?:^|\s)[למב]?(?:קדושת לוי|לוי|קניג|קעניג|מוצפי|מגיד|חוזה|החוזה|צדקה|שך|סאלי|נדבורנה|אוירבאך|אויערבאך|אוירבך|איורבאך|אויקבאך|בנין דוד|מאירים|שלום רב|דרכי איש|דרכש|יומי|עקיבא|ברסלב|אגרות|שס|פחד יצחק|חיי יצחק|חיי|בעל התניא|אור החיים|חתם סופר|חתס|יסוד העבודה|אבא שאול|כף החיים|כף|מודעי|חבד|אושר עד|אושר|רמי לוי|רמי|נטו חסכון|נטו|שפע|סושי|מעזריטש|הרן|אוהב ישראל|רפול|שבט הלוי|קארו|חידא|מהריץ)(?=\s|$)/;
// "פ ב 50 / אניליביץ לכהנמן": פנימי בני ברק. רק עם רחוב מובהק של בני ברק, כי בשמש "ב" היא רמה ב
const BB_SHORT = /^(פ|פנימי)\s+ב(?=\s*(?:\d|$))/m;
const BB_NAMES = /(?:^|\s)[למב]?(?:אניליביץ|אנילביץ|אנילביץ|כהנמן|הרב שך|ז'?בוטינסקי|זבודינסקי|דנגור|השומר|מלצר|סוקולוב|אהרונוביץ|בירנבוים|גניחובסקי|דמשק אליעזר|מתיתיהו|אבוחצירא|אבוחצירה|אפשטיין|פרדו|בר כוכבא|פרדס כץ|ויזניץ|נורוק)(?=\s|$)/;

/** משלים את שם העיר בנסיעה פנימית שנכתבה בקיצור. אחרת מחזיר את הטקסט כמו שהוא */
export function expandShorthand(text) {
  const raw = String(text || "");
  const lines = raw.split("\n").slice(0, 6);
  if (lines.some((l) => BB_SHORT.test(l.trim())) && lines.some((l) => BB_NAMES.test(normalizeText(l))) && !/רמה|רמת|שמש/.test(raw)) {
    return raw.split("\n").map((l) => (BB_SHORT.test(l.trim()) ? l.trim().replace(BB_SHORT, "$1 בב") : l)).join("\n");
  }
  for (const line of lines) {
    const norm = normalizeText(line);
    if (norm.split(" ").length > 10) continue;
    const hill = BEITAR_HILL.exec(norm);
    if (!hill || !BEITAR_NAMES.test(norm.slice(0, hill.index))) continue;
    if (/(^|\s)(?:ביתר|שמש|ים|ירושלים|בב|בני ברק|ספר|אלעד|אשדוד)(\s|$)/.test(normalizeText(raw))) return raw;
    // המחיר אחרי הגבעה ("לוי 106 לאי 25": 106 הוא מספר הבית)
    const after = extractPrice(norm.slice(hill.index + hill[0].length));
    return after && after > 90 ? raw : `פנימי ביתר\n${raw}`;
  }
  return raw;
}

export function createMatcher(citiesData, streetsData = {}, ilData = null) {
  const phrases = new Map();
  const abbreviations = new Set();
  // כל שמות המקומות כפי שנהג מקליד אותם, כולל דו-משמעיים ש-findPlaces משמיט (לזיהוי פקודות בלבד)
  const commandPlaces = new Set();

  const add = (raw, city, kind) => {
    const norm = normalizeText(raw);
    const minLen = kind === "alias" ? 2 : kind === "neighborhood" || kind === "village" ? 3 : 4;
    if (norm.length < minLen) return;
    if (GENERIC_EXCLUDE_WORDS.has(norm)) return;
    if (kind === "street" && PERSON_NAME_STREETS.has(norm)) return;
    if (kind === "alias" && /["'׳״\-.]/.test(String(raw))) abbreviations.add(norm);

    let byCity = phrases.get(norm);
    if (!byCity) phrases.set(norm, (byCity = new Map()));
    if ((KIND_RANK[byCity.get(city)] || 0) < KIND_RANK[kind]) {
      byCity.set(city, kind);
    }
  };

  for (const c of citiesData.cities) {
    for (const name of [c.name, ...(c.aliases || []), ...(c.neighborhoods || []), ...(c.surroundingVillages || [])]) {
      commandPlaces.add(normalizeText(name));
    }
    add(c.name, c.name, "alias");
    (c.aliases || []).forEach((a) => add(a, c.name, "alias"));
    (c.neighborhoods || []).forEach((n) => add(n, c.name, "neighborhood"));
    (c.surroundingVillages || []).forEach((v) => add(v, c.name, "village"));
    (c.streets || []).forEach((s) => add(s, c.name, "street"));
  }

  for (const [city, list] of Object.entries(streetsData)) {
    list.forEach((s) => add(s, city, "street"));
  }

  // כל היישובים, השכונות והרחובות בישראל (places-il.json, מהמאגר הרשמי). רק משלים:
  // ביטוי שכבר קיים ב-cities.json / streets-full.json לא נוגעים בו ("רמות" נשאר שכונה בירושלים).
  // יישוב חדש נכנס כ"כפר" (חלש משכונה), ורחוב שקיים בכמה ערים נופל לבד (לא ברור לאיזו עיר)
  // ביטויים שנכנסו מהמאגר הארצי (חלשים יותר: בלי חיתוך של כ/ש/ו בתחילת מילה)
  const ilPhrases = new Set();
  if (ilData?.towns?.length) {
    const baseKeys = new Set(phrases.keys());
    const key = (s) => normalizeText(s).replace(/קריית/g, "קרית");
    const baseCity = new Map();
    for (const c of citiesData.cities) for (const n of [c.name, ...(c.aliases || [])]) baseCity.set(key(n), c.name);
    const SAME_CITY = { "תל אביב יפו": "תל אביב", "מודיעין מכבים רעות": "מודיעין" };
    const addIl = (raw, city, kind) => {
      const norm = normalizeText(raw);
      if (!norm || baseKeys.has(norm) || IL_SKIP.has(norm)) return;
      add(raw, city, kind);
      ilPhrases.add(norm);
      // "רבנו גרשום" / "רבינו גרשום": אותו רחוב בשני הכתיבים
      const words = norm.split(" ");
      const other = words.map((w) => (w === "רבנו" ? "רבינו" : w === "רבינו" ? "רבנו" : w)).join(" ");
      if (other !== norm && !baseKeys.has(other)) add(other, city, kind);
    };
    // שם יישוב במילה אחת שהוא גם שם רחוב בכמה ערים ("אלון", "ברכה", "הדר"): כנראה מילה רגילה או שם, לא נסיעה ליישוב
    const streetUse = new Map();
    // כמה ערים יש בהן רחוב בשם הזה ("יצחק רבין", "הרב קוק" בעשרות ערים: לא מקום מסוים)
    const nameUse = new Map();
    for (const t of ilData.towns) for (const s of new Set((t.streets || []).map(normalizeText))) {
      if (!s.includes(" ")) streetUse.set(s, (streetUse.get(s) || 0) + 1);
      nameUse.set(s, (nameUse.get(s) || 0) + 1);
    }
    for (const t of ilData.towns) {
      const k = key(t.name);
      const city = baseCity.get(k) || SAME_CITY[normalizeText(t.name)] || t.name;
      if (city === t.name) {
        const n = normalizeText(t.name);
        if (n.includes(" ") || (streetUse.get(n) || 0) < 6 || IL_KEEP.has(n)) {
          addIl(t.name, city, "village");
          if (/קרית/.test(t.name)) addIl(t.name.replace(/קרית/g, "קריית"), city, "village");
        }
      }
      // שכונות ורחובות רק בערים שהנהגים עובדים בהן. שכונה רק בשם של שתי מילים לפחות ("רמות ב", "גבעת שאול"),
      // כי שכונה במילה אחת ("ישנה", "קריה") היא לרוב מילה רגילה בנסיעה של עיר אחרת
      if (!IL_DETAIL_CITIES.has(city)) continue;
      const detailed = (x) => {
        const n = normalizeText(x);
        return n.includes(" ") && !IL_GENERIC.test(n) && (nameUse.get(n) || 0) < 3;
      };
      for (const nb of t.neighborhoods || []) {
        if (detailed(nb)) addIl(nb, city, "neighborhood");
        // שכונה במילה אחת ("ברנע", "אפרידר") רק בערים שאין להן רשימה משלהן ב-cities.json, ורק שם נדיר
        // (לא רחוב בשום עיר אחרת, 5 אותיות ומעלה) כדי שמילה רגילה לא תהפוך לשכונה
        else if (!IL_STREET_CITIES.has(city)) {
          const n = normalizeText(nb);
          if (!n.includes(" ") && n.length >= 5 && !IL_GENERIC.test(n) && !streetUse.has(n)) addIl(nb, city, "neighborhood");
        }
      }
      if (IL_STREET_CITIES.has(city)) for (const s of t.streets || []) if (detailed(s)) addIl(s, city, "street");
    }
  }

  // שמות הרחובות והשכונות של כל עיר, גם כאלה שקיימים בכמה ערים ו-findPlaces משייך לעיר אחרת
  const localNames = new Map();
  const learnLocal = (city, list) => {
    const set = localNames.get(city) || localNames.set(city, new Set()).get(city);
    for (const raw of list || []) {
      const words = normalizeText(raw).split(" ").filter(Boolean);
      const bare = words.filter((w) => !LOCAL_TITLES.has(w));
      for (const form of [words, bare]) if (form.join("").length >= 4) set.add(form.join(" "));
    }
  };
  for (const c of citiesData.cities) learnLocal(c.name, [...(c.neighborhoods || []), ...(c.streets || [])]);
  for (const [city, list] of Object.entries(streetsData)) learnLocal(city, list);
  for (const t of ilData?.towns || []) if (IL_DETAIL_CITIES.has(t.name)) learnLocal(t.name, [...(t.neighborhoods || []), ...(t.streets || [])]);
  const isLocalName = (city, phrase) => Boolean(localNames.get(city)?.has(phrase));

  const byFirstToken = new Map();
  for (const [phrase, byCity] of phrases) {
    const best = Math.max(...[...byCity.values()].map((k) => KIND_RANK[k]));
    let winners = [...byCity].filter(([, k]) => KIND_RANK[k] === best);
    // "תל ציון" הוא גם עיר בפני עצמה וגם כינוי של "שער בנימין": השם של העיר עצמה גובר (אחרת הביטוי נופל לגמרי)
    if (winners.length > 1) {
      const own = winners.filter(([c]) => normalizeText(c) === phrase);
      if (own.length === 1) winners = own;
    }
    if (winners.length !== 1) continue;
    const [city, kind] = winners[0];
    const tokens = phrase.split(" ");
    const isAbbr = abbreviations.has(phrase);
    const entry = {
      phrase,
      tokens,
      city,
      kind,
      maxCut: tokens.length === 1 && tokens[0].length <= 2 && !isAbbr ? 0 : isAbbr ? 1 : 2,
      il: ilPhrases.has(phrase),
    };
    if (!byFirstToken.has(tokens[0])) byFirstToken.set(tokens[0], []);
    byFirstToken.get(tokens[0]).push(entry);
  }

  function findPlaces(text) {
    const tokens = normalizeText(text).split(" ").filter(Boolean);
    const hits = [];

    tokens.forEach((tok, i) => {
      // מילים רגילות שאסור לפרק לאות + מקום: "במספר" הוא לא ב+מ+"ספר" (מודיעין עילית), "משמש" הוא לא מ+"שמש"
      if (NO_PREFIX_WORDS.has(tok)) return;
      // "מפתח של רכב" הוא לא מ+"פתח" (תקווה)
      if (/^[הול]?מפתח$/.test(tok) && !/^תקוו?ה$/.test(tokens[i + 1] || "")) return;
      // אם המילה השלמה היא "מנחם", אסור לחתוך "מ" כדי להתאים למושב "נחם"
      const isMenachemName = tok === "מנחם";

      for (let cut = 0; cut <= 2 && cut < tok.length; cut++) {
        if (cut > 0 && isMenachemName) continue;

        const prefix = tok.slice(0, cut);
        if ([...prefix].some((ch) => !PREFIX_LETTERS.has(ch))) break;

        const subWord = tok.slice(cut);
        for (const e of byFirstToken.get(subWord) || []) {
          // "שמש לים 100": לירושלים. רק מיד אחרי מקום אחר, וכש"ים" לא כבר נכתב ("ים ספר... וחזור לים", "קרוב לים"), ולא "לים המלח"
          const toJerusalem = tok === "לים" && e.phrase === "ים" && !tokens.slice(0, i).includes("ים")
            && hits.some((h) => h.end === i - 1 && h.city !== "ירושלים")
            && !/^(?:המלח|סוף|התיכון|כנרת|הכנרת)$/.test(tokens[i + 1] || "");
          if (cut > e.maxCut && !toJerusalem) continue;
          // מהמאגר הארצי: רק "ל", "מ", "ב", "ה" לפני השם ("כנען" הוא לא כ+"נען"), ושם קצר בלי שום תחילית
          if (e.il && prefix && (!/^(?:ו?[למבה]|[למב]ה)$/.test(prefix) || (e.tokens.length === 1 && e.phrase.length <= 3))) continue;

          // אם המילה היא "מלאכי" ואחריה "הנביא" - זה רחוב מלאכי הנביא בבית שמש, לא קריית מלאכי!
          if (e.phrase === "מלאכי" && tokens[i + 1] === "הנביא") continue;
          // "חולדה הנביאה", "דבורה הנביאה": רחוב על שם נביא, לא היישוב
          if (e.kind === "village" && ["הנביא", "הנביאה", "המלך", "המלכה"].includes(tokens[i + e.tokens.length])) continue;

          if (e.tokens.every((t, k) => k === 0 || tokens[i + k] === t)) {
            hits.push({ ...e, start: i, end: i + e.tokens.length - 1, prefix });
          }
        }
      }
    });

    hits.sort(
      (a, b) =>
        b.end - b.start - (a.end - a.start) ||
        b.phrase.length - a.phrase.length ||
        KIND_RANK[b.kind] - KIND_RANK[a.kind]
    );

    const used = new Set();
    const places = [];
    for (const h of hits) {
      let free = true;
      for (let k = h.start; k <= h.end; k++) {
        if (used.has(k)) free = false;
      }
      if (!free) continue;
      for (let k = h.start; k <= h.end; k++) used.add(k);

      places.push({
        city: h.city,
        kind: h.kind,
        phrase: h.phrase,
        start: h.start,
        end: h.end,
        role: h.prefix.includes("מ") ? "from" : h.prefix.includes("ל") ? "to" : null,
        // מהמאגר הארצי (ראיה חלשה יותר מ-cities.json)
        il: Boolean(h.il),
      });
    }

    return places.sort((a, b) => a.start - b.start);
  }

  // מילים מקובלות שיכולות להקדים עיר מוצא מבלי להפוך אותה ליעד
  const ROUTE_PREFIX_MODIFIERS = new Set([
    "דחוף", "מיידי", "מידי", "זמן", "זמנים", "הלוך", "הוש", "הלוש", "הלוך ושוב",
    "ספיישל", "טנדר", "מיניק", "וואן", "משלוח", "שקית", "חבילה", "הפצה",
    "נסיעה", "מ", "יוצא", "יציאה", "פ", "פנימי", "קבוצה", "סדרן", "נהג",
    "שמ", "בוט", "דרייבוט", "אובר", "רעדליך", "חסדיש", "חסידיש", "הקפצה", "מינק", "גגון",
    "דק", "דקות", "דקה", "שעה", "שעתיים", "יש", "עוד", "בעוד", "בשעה", "עכשיו", "היום", "הלילה", "בוקר", "בבוקר", "ערב", "בערב",
    "קבלה", "נחת", "בנחת", "ספישל", "סיינה", "סטיישן", "מעטפה", "קרטון", "נהגת", "אזור", "איזור", "צמצם"
  ]);
  // "20:00", "15 דק'" לפני העיר: שעה, לא מקום מוצא
  const isStatusToken = (t) => ROUTE_PREFIX_MODIFIERS.has(t) || /^\d+(?:ש|שח|דק)?$|^א\d$/.test(t);

  // מילים שיכולות להופיע בכותרת או מתחתיה ואינן מקום
  const HEADER_WORDS = new Set([
    "נק", "נקודה", "נקודות", "נקו", "ש", "שח", "שקל", "ביט", "פייבוקס", "פיבוקס", "פיי", "מזומן", "פתק", "או", "א1", "א2", "מעל", "מיני",
    "מיידית", "קצר", "קצרה", "נקי", "בלבד", "חובה", "לבקש", "לפיש", "לפי", "ללא", "לא", "לי", "לך", "ליד", "לקוח", "לקוחה", "לנהג", "למתחייב", "למקדים",
    "לשעה", "לילה", "לפון", "לתייג", "להיסגר", "לצרף", "לזריז", "לקחת", "למסור", "להביא",
  ]);

  // שתי ערים (בשמן, לא רחובות) באותה שורה: [א, ב]. שלוש ומעלה, או בכמה שורות: null
  function routeLineCities(places, text) {
    if (!String(text || "").includes("\n")) return null;
    let start = 0;
    let found = null;
    for (const line of String(text).split("\n")) {
      const end = start + normalizeText(line).split(" ").filter(Boolean).length;
      const cities = [...new Set(places.filter((p) => p.kind === "alias" && p.start >= start && p.end < end).map((p) => p.city))];
      // "ביתר צמצם / צור הדסה ים 120": העיר שבכותרת היא של הנהגים שמחפשים, וצריך להגיע אליהם
      if (cities.length === 1 && !found) return null;
      if (cities.length >= 2) {
        if (found || cities.length > 2) return null;
        found = cities;
      }
      start = end;
    }
    return found;
  }

  function resolveRoles(places, text = "") {
    // "ים אשקלון 450 / מלכי ישראל / מהרשבי זמן": כששתי ערים כתובות באותה שורה, הן המסלול.
    // שם של עיר בהמשך ההודעה (רחוב, ישיבה, שולח) לא משנה מוצא ויעד
    const route = routeLineCities(places, text);
    if (route) {
      const rest = [...new Set(places.map((p) => p.city))].filter((c) => !route.includes(c));
      if (rest.length) {
        const own = resolveRoles(places.filter((p) => route.includes(p.city)));
        return { from: own.from, to: own.to, cities: [...own.cities, ...rest] };
      }
    }
    const seen = new Map();
    for (const p of places) {
      if (!seen.has(p.city)) {
        seen.set(p.city, {
          city: p.city,
          role: p.role,
          start: p.start,
          end: p.end,
          phrase: p.phrase,
          kind: p.kind
        });
      } else if (!seen.get(p.city).role && p.role && (seen.get(p.city).kind !== "alias" || p.kind === "alias")) {
        // "ירושלים שמש 170 / לשד' ש"י עגנון": רחוב עם "ל" לא הופך עיר שכבר כתובה בשמה ליעד
        seen.get(p.city).role = p.role;
      }
    }
    const cities = [...seen.values()];
    if (cities.length === 0) {
      return { from: null, to: null, cities: [] };
    }

    if (cities.length === 1) {
      const single = cities[0];

      // אם העיר קיבלה תפקיד 'to' מפורש (כגון "לשמש", "לבית שמש", "ל-ים", "אל שמש")
      if (single.role === "to") {
        return {
          from: null,
          to: single.city,
          cities: [single.city],
        };
      }

      // בדיקת הטוקנים המקדימים שמופיעים לפני העיר
      const normTokens = normalizeText(text).split(" ").filter(Boolean);
      const tokensBefore = normTokens.slice(0, single.start);

      // בדיקה האם בטקסט לפני הביטוי יש סימן מחבר ברור (למשל: "נווה דניאל & שמש", "צור הדסה - שמש")
      const rawStr = String(text || "");
      const phraseIdx = rawStr.indexOf(single.phrase);
      const textBefore = phraseIdx > 0 ? rawStr.slice(0, phraseIdx) : "";
      const hasConnectorBefore = /(?:&|\-|–|->|>|⬅️|➡️|ל|אל|עד)\s*$/.test(textBefore.trim());

      // האם קיימים טוקנים לפני העיר שאינם מילות סטטוס מותרות?
      const nonStatusTokens = tokensBefore.filter((t) => !isStatusToken(t));

      if (hasConnectorBefore || nonStatusTokens.length > 0) {
        // העיר מופיעה במיקום השני, וקודם לה מוקד/מילה שאינה סטטוס!
        // במבנה מוניות ישראלי קלאסי: [מוצא] [יעד] [מחיר] -> העיר היא היעד ולא המוצא!
        return {
          from: null,
          to: single.city,
          cities: [single.city],
        };
      }

      return {
        from: single.city,
        to: null,
        cities: [single.city],
      };
    }

    const asFrom = cities.find((c) => c.role === "from");
    const asTo = cities.find((c) => c.role === "to" && c !== asFrom);
    const from = asFrom || (asTo ? cities.find((c) => c !== asTo) : cities[0]);
    const to = asTo || cities.find((c) => c !== from);
    return {
      from: from?.city ?? null,
      to: to?.city ?? null,
      cities: cities.map((c) => c.city),
    };
  }

  // בדיקת מעברים פנימיים מובהקים בבית שמש (כמו "רמה ד לב", "רמה ד> ה", "רמה ד & נעימי", "חפציבה לקריה")
  // מגן בצורה הרמטית מפני מילים עבריות תמימות (כמו "בלבד", "בדודיקה", "למאזדה", "מניות")
  function detectInternalTransitionBeitShemesh(text) {
    const raw = String(text || "");
    const norm = normalizeText(raw);

    // 1. כינויים מפורשים של פנימי בית שמש
    if (/(^|\s)(פנימי\s+שמש|שמש\s+פנימי|פ\s+שמש|שמש\s+פ|פנימי\s+בש|בש\s+פנימי|פ\s+בש|בש\s+פ)(\s|$)/i.test(norm)) {
      return true;
    }

    // 2. מעבר בין שני מוקדים בבית שמש עם גבולות מילה מחמירים ומחבר מפורש חובה
    const NAMED = "רמת\\s*בית\\s*שמש\\s*[א-ה]|רמה\\s*[א-ה]|רמ[א-ה]|לב\\s*הרמה|חפציבה|ה?קרייה|ה?קריה|מרכז\\s*ביג|אזור\\s*התעשייה\\s*ביג|אזה\"ת\\s*ביג|ה?ביג|ה?נעימי|סאן\\s*מול|שיינפלד|יפה\\s*נוף|נווה\\s*שמיר|משקפיים|רמת\\s*אברהם|בית\\s*שמש\\s*הישנה|העיר\\s*הוותיקה|ה?וותיקה|הישנה|סמטת\\s*הגפן|(?:סמטת\\s*)?ה?גפן|כינור\\s*דוד|הר\\s*מירון|מלאכי\\s*הנביא|זכריה\\s*הנביא|חגי\\s*הנביא|צפניה\\s*הנביא|חבקוק\\s*הנביא|עמוס\\s*הנביא|מיכה\\s*הנביא|יונה\\s*הנביא|הושע\\s*הנביא|נחום\\s*הנביא|יואל\\s*הנביא|אלישע\\s*הנביא|אליהו\\s*הנביא|שמואל\\s*הנביא|ישעיהו\\s*הנביא|ירמיהו\\s*הנביא|יחזקאל\\s*הנביא|עליית\\s*הנוער|עלית\\s*הנוער|שדרות\\s*האמוראים|שד'?\\s*האמוראים|קדושת\\s*אהרן|קדושת\\s*אהרון|הרב\\s*הרצוג|הרצוג|נהרדעא?|המכללה\\s*לשוטרים|מכללת\\s*השוטרים|מכללה\\s*לשוטרים|ריבל|תלמוד\\s*בבלי|אור\\s*שמח|נהר\\s*הירדן|הירדן|נחל\\s*[א-ת]+|משמר|ברכיהו?|ה?ברוש|מחסיה|אדרת|צרעה|הרטוב|הר\\s*טוב|אזה\"ת\\s*הרטוב|ישעי|זכריה";

    const SYMBOL_CONN = "(?:=>|->>|-->|->|>|⬅️|➡️|👈|👉|—|-|–|&|\\+|\\/|\\\\)";

    // א. מוקד נקוב או אות רמה עם סימן מפריד ("ברוש - לד", "נחל משמר & ד")
    const symRe1 = new RegExp(`(?<![א-ת])(?:${NAMED})\\s*${SYMBOL_CONN}\\s*(?:${NAMED}|ל?[א-ה])(?![א-ת])`, "i");
    const symRe2 = new RegExp(`(?<![א-ת])[א-ה]\\s*${SYMBOL_CONN}\\s*(?:${NAMED})(?![א-ת])`, "i");

    // ב. מחבר מילולי ("נחל משמר לברכיה", "רמה ד לביג", "רמה ב לד", "ד להישנה")
    const toNamedRe1 = new RegExp(`(?<![א-ת])(?:${NAMED})\\s+(?:ל|אל|עד)\\s*(?:${NAMED})(?![א-ת])`, "i");
    const toLetterRe1 = new RegExp(`(?<![א-ת])(?:${NAMED})\\s+(?:ל|אל|עד|לרמה|אל\\s+רמה)\\s*[א-ה](?![א-ת])`, "i");
    const toNamedRe2 = new RegExp(`(?<![א-ת])[א-ה]\\s+(?:ל|אל|עד)\\s*(?:${NAMED})(?![א-ת])`, "i");

    // ג. מעבר קצר בין אותיות רמה בלבד כמילים שלמות מבודדות: "ד>ה", "ד -> ה", "ד לה", "ד > ב"
    const toLetterRe2 = /(?<![א-ת])[א-ה](?:\s*(?:=>|->>|-->|->|>|⬅️|➡️|👈|👉|—|-|–|&|\+|\/|\\)\s*|\s+(?:ל|אל|עד|לרמה|אל\s+רמה)\s*)[א-ה](?![א-ת])/i;

    if (
      symRe1.test(raw) || symRe1.test(norm) ||
      symRe2.test(raw) || symRe2.test(norm) ||
      toNamedRe1.test(raw) || toNamedRe1.test(norm) ||
      toLetterRe1.test(raw) || toLetterRe1.test(norm) ||
      toNamedRe2.test(raw) || toNamedRe2.test(norm) ||
      toLetterRe2.test(raw)
    ) {
      return true;
    }

    // ד. שני מוקדים נקובים מובהקים בבית שמש על שורות נפרדות או מופרדים במחיר (למשל: "שמש הר טוב 70\nמלאכי הנביא זמן")
    const namedRe = new RegExp(`(?<![א-ת])(?:${NAMED})(?![א-ת])`, "gi");
    const allNamedMatches = [...norm.matchAll(namedRe)].map((m) => m[0].trim());
    const uniqueNamed = [...new Set(allNamedMatches)];
    if (uniqueNamed.length >= 2) {
      const price = extractPrice(raw);
      if (!price || price <= 110) {
        return true;
      }
    }

    // "בתוך רמה ד", "בתוך שמש", "בתוך בית שמש", "בתוך הרמה"
    if (/(^|\s)בתוך\s+(?:רמה\s+[א-ה]|[א-ה]|שמש|בית\s+שמש|הרמה)(\s|$)/i.test(norm)) {
      return true;
    }

    return false;
  }

  // בדיקת מעבר פנימי מובהק בירושלים
  function detectInternalTransitionJerusalem(text) {
    const raw = String(text || "");
    const norm = normalizeText(raw);
    const patterns = [
      /(^|\s)(פנימי\s+ים|ים\s+פנימי|פ\s+ים|ים\s+פ)(\s|$)/i,
      /(^|\s)(הר נוף|גבעש|גבעת שאול|רמות|בית וגן|גילה|גאולה|מאה שערים|סנהדריה|בר אילן|טדי|קבר רחל|רוממה)\s*(?:ל|>|->|&|-|אל)\s*(הר נוף|גבעש|גבעת שאול|רמות|בית וגן|גילה|גאולה|מאה שערים|סנהדריה|בר אילן|טדי|קבר רחל|רוממה)/i
    ];
    return patterns.some((p) => p.test(raw) || p.test(norm));
  }

  // שורת הכותרת של נסיעה פנימית: רק שם העיר, מחיר ומילות סטטוס ("שמש 50", "13:00 / שמש 80 נק'", "פנימי בב").
  // מחזיר את השורות שמתחתיה, או null
  function internalHeader(text, home) {
    const lines = String(text || "").trim().split(/\n\s*\n/)[0].split("\n").filter((l) => /[א-ת\d]/.test(l));
    for (let i = 0; i < Math.min(3, lines.length); i++) {
      const aliases = findPlaces(lines[i]).filter((p) => p.kind === "alias");
      const words = normalizeText(lines[i]).split(" ");
      const loose = words.filter((w, k) => !aliases.some((p) => k >= p.start && k <= p.end) && !isStatusToken(w) && !HEADER_WORDS.has(w));
      if (!aliases.length) {
        if (loose.length) return null;
        continue;
      }
      if (loose.length || aliases.some((p) => p.city !== home || p.role)) return null;
      return { below: lines.slice(i + 1, i + 5) };
    }
    return null;
  }

  // מה שכתוב מתחת לכותרת הוא רחובות של אותה עיר, גם כשיש מקום בשם הזה בעיר אחרת ("פנימי שמש 50 / דרכי איש ל ד").
  // מחזיר את המקומות בלי הערים שנקלטו בטעות
  function withoutStreetNamesakes(text, home, places) {
    if (places.every((p) => p.city === home)) return places;
    // "דרכי איש רמה ד 50": בלי שם של שום עיר, שכונה של העיר ולידה רחוב שקיים גם בה
    if (!places.some((p) => p.kind === "alias") && places.some((p) => p.city === home && p.kind === "neighborhood")) {
      return places.filter((p) => p.city === home || p.kind === "village" || !isLocalName(home, p.phrase));
    }
    const header = internalHeader(text, home);
    if (!header) return places;
    const declared = internalCityOf(text) === home;
    // נסיעה נוספת באותה הודעה ("פ שמש / ים שמש 170"): לא נוגעים
    if (header.below.some((l) => findPlaces(l).some((p) => p.kind === "alias" && p.city !== home) && (extractPrice(l) || new Set(findPlaces(l).filter((p) => p.kind === "alias").map((p) => p.city)).size > 1))) return places;
    if (declared) return places.filter((p) => p.city === home);
    return places.filter((p) => p.city === home || p.kind === "alias" || p.kind === "village" || !isLocalName(home, p.phrase));
  }

  // "שמש 50 / חופציבה לד", "בב 50 / זבודינסקי 72 לכהנמן": פנימי בלי המילה פנימי, גם כשהרחובות לא מוכרים.
  // רק במחיר של פנימי, כשבכותרת אין שום מקום נוסף, ומתחתיה כתוב מאיפה לאן
  function impliedInternal(text, home) {
    const header = internalHeader(text, home);
    if (!header?.below.length) return false;
    // "שמש / זכריה שמש 80": שורת מסלול נוספת, לא רחובות
    if (header.below.some((l) => findPlaces(l).some((p) => p.kind === "alias"))) return false;
    const price = extractPrice(text);
    if (!price || price > (home === "ירושלים" ? 110 : 90)) return false;
    const below = header.below.join("\n");
    const words = normalizeText(below).split(" ").filter((w) => /[א-ת]/.test(w) && !isStatusToken(w) && !HEADER_WORDS.has(w));
    if (words.length < 2) return false;
    const zone = home === "בית שמש" && /(?:^|\s)(?:ל\s?[א-ה]|רמ[הת] [א-ה]|[למ]?רמ[א-ה])(?=\s|$)/.test(normalizeText(below));
    return zone || /[א-ת'"]\s*(?:&|>|◀|👈|➡|⬅|←|→|\s[-–]\s|\s\/\s)/u.test(below) || words.slice(1).some((w) => /^ל[א-ת]{3,}/.test(w));
  }

  function checkInternalRide(text, home, places, externalCities, groupName) {
    const norm = normalizeText(text);
    const isExplicitHomeInternal = isExplicitInternal(text, home);
    const price = extractPrice(text);

    // הגנת מחיר פנימי: נסיעה במחיר 130 ש"ח ומעלה אינה פנימית רגילה
    const isMultiOrHourly = /(^|\s)(?:הוש|הלוש|הלוך\s+ושוב|מיניק|לפיש|לפי\s+שעה|לפי\s+שעות|נגרר)(\s|$)/i.test(text);
    const maxInternalPrice = isMultiOrHourly ? 230 : 125;
    if (price && price > maxInternalPrice && !norm.includes("פנימי")) {
      return { ok: false, reason: `נפסל מפנימי: מחיר גבוה לנסיעה פנימית (${price} ש"ח)` };
    }

    // בדיקת מסלול בינעירוני מובהק:
    const detectedCityAliases = places.filter((p) => p.kind === "alias").map((p) => p.city);
    const distinctCities = [...new Set(detectedCityAliases)];
    if (distinctCities.length >= 2) {
      return { ok: false, reason: `נפסל מפנימי: מזוהה מסלול בינעירוני בין ${distinctCities.join(" ל-")}` };
    }

    // טיפול בערים חיצוניות
    if (externalCities.length > 0) {
      // "ים פנימי 120 / בעל שם טוב כותל": העיר האחרת מופיעה רק כשם רחוב (שיש גם בעיר אחרת). הפנימי המפורש גובר
      const externalStrong = places.some((p) => p.city !== home && p.kind !== "street");
      if (isExplicitHomeInternal && !externalStrong) {
        return { ok: true, reason: `פנימי ${home}: הוגדר מפורשות כפנימי (רחוב בשם של עיר אחרת לא משנה)` };
      }
      if (isExplicitHomeInternal && (!price || price <= 110 || isMultiOrHourly)) {
        return { ok: true, reason: `פנימי ${home}: הוגדר מפורשות כפנימי (${price ? price + " ש\"ח" : "מחיר מקומי"})` };
      }
      return { ok: false, reason: `נפסל מפנימי: מופיעה עיר חיצונית (${externalCities.join(", ")})` };
    }

    // בדיקת מעברים פנימיים ספציפיים לפי עיר
    if (home === "בית שמש" && detectInternalTransitionBeitShemesh(text)) {
      return { ok: true, reason: `פנימי בית שמש: זוהה מעבר בין שכונות/רחובות בעיר` };
    }
    if (home === "ירושלים" && detectInternalTransitionJerusalem(text)) {
      return { ok: true, reason: `פנימי ירושלים: זוהה מעבר פנימי בתוך ירושלים` };
    }

    // אם זוהתה הצהרת פנימי מפורשת של עיר הבית
    if (isExplicitHomeInternal) {
      return { ok: true, reason: `פנימי ${home}: צוין מפורשות` };
    }

    // אם כל המוקדים שזוהו בהודעה שייכים אך ורק לעיר הבית ואין אף עיר חיצונית
    // (מושבים ואזורים כפריים כמו רוגלית או נס הרים אינם נחשבים נסיעה פנימית בעיר!)
    if (externalCities.length === 0) {
      const nonVillageSpots = places.filter((p) => p.city === home && p.kind !== "village");
      const homePhrases = [...new Set(nonVillageSpots.map((p) => p.phrase))];
      // שני מוקדים של ממש ("ים 120 קבלה / רכס לתלפיות"), לא שם העיר ומוקד אחד: עד מחיר פנימי מלא
      const spots = new Set(nonVillageSpots.filter((p) => p.kind !== "alias").map((p) => p.phrase)).size;
      if (homePhrases.length >= 2 && (!price || price <= (spots >= 2 ? maxInternalPrice : 110) || isMultiOrHourly)) {
        return { ok: true, reason: `פנימי ${home}: מעבר בין מוקדים בעיר (${homePhrases.join(" ⬅️ ")})` };
      }
    }

    // אם זוהתה שכונה או רחוב של עיר הבית
    const localSpots = places.filter((p) => p.city === home && (p.kind === "neighborhood" || p.kind === "street"));
    if (localSpots.length > 0) {
      if (price && (price <= 90 || isMultiOrHourly)) {
        return { ok: true, reason: `פנימי ${home}: זוהה מוקד מקומי "${localSpots[0].phrase}" עם מחיר (${price} ש"ח)` };
      }
      if (norm.includes("בתוך") || isExplicitHomeInternal) {
        return { ok: true, reason: `פנימי ${home}: זוהה מוקד מקומי "${localSpots[0].phrase}"` };
      }
    }

    if (impliedInternal(text, home)) {
      return { ok: true, reason: `פנימי ${home}: שם העיר לבד, מחיר של פנימי, ומתחת מאיפה לאן` };
    }

    // בדיקה לפי שם הקבוצה (אם הקבוצה ייעודית לפנימי שמש)
    const groupNorm = normalizeText(groupName);
    if (groupNorm.includes("פנימי שמש") || groupNorm.includes("בית שמש בלבד")) {
      const hasPrice = /\b\d{2,3}\b/.test(text);
      if (hasPrice) {
        return { ok: true, reason: `פנימי ${home} (מתוך קבוצה ייעודית)` };
      }
    }

    return { ok: false, reason: `אין בהודעה סימן לנסיעה פנימית בתוך ${home}` };
  }

  function parseDriverCommand(text) {
    let clean = String(text || "").trim();
    const norm = normalizeText(clean);

    // 1. פקודת מסלול מקוצרת (שתי ערים שונות)
    const routeShorthand = norm.match(/^(?:פ|פנוי)\s+([א-ת]+)\s+([א-ת]+)$/);
    if (routeShorthand) {
      const p1 = findPlaces(routeShorthand[1])[0]?.city;
      const p2 = findPlaces(routeShorthand[2])[0]?.city;
      if (p1 && p2 && p1 !== p2) {
        return { mode: "route", origin: p1, destination: p2, displayText: `${p1} ⬅️ ${p2}` };
      }
    }

    // פקודת מסלול רגילה: "פנוי בית שמש לירושלים"
    const roles = resolveRoles(findPlaces(clean), clean);
    if (roles.from && roles.to && roles.from !== roles.to) {
      return { mode: "route", origin: roles.from, destination: roles.to, displayText: `${roles.from} ⬅️ ${roles.to}` };
    }

    // 2. פקודת פנימי מפורשת: מכילה את המילה "פנימי"
    // "פנוי שמש פנימי", "שמש פנימי", "פנימי שמש", "פנוי מירון פנימי", "פנוי ים פנימי", "פ שמש פ", "פ ים פ"
    const isExplicitInternalCmd = /(^|\s)פנימי(\s|$)/.test(norm) ||
      /^(?:פ|פנוי)\s+[א-ת]+\s+פ$/.test(norm) ||
      /^[א-ת]+\s+פ$/.test(norm);

    if (isExplicitInternalCmd) {
      const cleanWithoutInternal = clean.replace(/פנימי/g, "").replace(/\bפ\b/g, "").trim();
      const places = findPlaces(cleanWithoutInternal.length > 0 ? cleanWithoutInternal : clean);
      const city = places[0]?.city || DEFAULT_CITY;
      return { mode: "internal", origin: city, destination: null, displayText: `${city} (פנימי בלבד)` };
    }

    // 3. חיפוש עיר יחידה (ללא המילה "פנימי"):
    // "פנוי ים", "פנוי שמש", "פנוי מירון", "פ ים", "פ שמש", "שמש", "ים", "מירון", "שמש צמצם"
    // לפי ההגדרה החדשה: מחפש בתוך ומחוץ לעיר כאחד!
    const singlePlaces = findPlaces(clean);
    const city = singlePlaces[0]?.city || DEFAULT_CITY;
    return { mode: "city_all", origin: city, destination: null, displayText: `${city} (בתוך ומחוץ לעיר)` };
  }

  // העיר של "פ X" / "פנימי X" / "X פנימי" / "X פ" בתחילת שורה. רק כינוי של עיר (לא רחוב או שכונה)
  // רק בראש ההודעה (3 השורות הראשונות עם מילים): בהודעה עם כמה נסיעות, "פ שמש 60" בהמשך שייך לנסיעה אחרת
  function internalCityOf(text) {
    const firstBlock = String(text || "").trim().split(/\n\s*\n/)[0];
    const head = firstBlock.split("\n").map(normalizeText).filter((l) => /[א-ת]/.test(l)).slice(0, 3);
    for (const norm of head) {
      const m = norm.match(/^(?:פ|פנימי)\s+([א-ת]+(?:\s[א-ת]+)?)/) || norm.match(/^([א-ת]+(?:\s[א-ת]+)?)\s+(?:פ|פנימי)(?:\s|$)/);
      if (!m) continue;
      const alias = findPlaces(m[1]).find((p) => p.kind === "alias" && p.start === 0);
      if (alias) return alias.city;
    }
    return null;
  }

  // הודעה עם כמה נסיעות (מופרדות בשורה ריקה, בכל אחת שם של עיר): כל נסיעה נבדקת לבד, ומספיק שאחת מתאימה
  function rideMatches(text, state, groupName = "") {
    const blocks = String(text || "").split(/\n\s*\n/).map((b) => b.trim()).filter((b) => /[א-ת]/.test(b));
    const rides = blocks.filter((b) => findPlaces(stripStationAndLinks(b) || b).some((p) => p.kind === "alias"));
    if (rides.length >= 2) {
      let last = null;
      for (const b of rides) {
        const v = rideMatchesOne(b, state, groupName);
        if (v.ok) return { ...v, reason: `${v.reason} (אחת מכמה נסיעות בהודעה)` };
        last = v;
      }
      return last;
    }
    return rideMatchesOne(text, state, groupName);
  }

  // "יעד ים": כל נסיעה שמגיעה ל-ים, לא משנה מאיפה היא יוצאת. נסיעה בתוך העיר עצמה לא נחשבת
  function destinationMatches(matchText, dest, places, groupName = "") {
    const yes = (reason) => ({ ok: true, reason });
    const no = (reason) => ({ ok: false, reason });
    if (!dest) return no("לא נבחר יעד");
    const declared = internalCityOf(matchText);
    if (declared) return no(`נסיעה פנימית ב${declared}`);
    const roles = resolveRoles(places, matchText);
    if (!roles.cities.includes(dest)) return no(`${dest} לא מופיעה בהודעה`);
    if (roles.cities.length === 1) {
      // "רמה ד לרמה ב": נסיעה בתוך העיר, לא נסיעה שמגיעה אליה
      const internal = checkInternalRide(matchText, dest, places, [], groupName);
      if (internal.ok) return no(`נסיעה פנימית ב${dest}`);
      return roles.to === dest ? yes(`נוסעת ל${dest}`) : no(`${dest} מופיעה כמוצא או כנסיעה פנימית`);
    }
    if (roles.to === dest) return yes(`נוסעת ל${dest}${roles.from ? ` (מ${roles.from})` : ""}`);
    // "שמש ים לגבעז": היעד הוא העצירה הראשונה אחרי המוצא, והנסיעה ממשיכה הלאה
    for (const line of String(matchText).split("\n")) {
      const seq = [];
      for (const p of findPlaces(line)) {
        if (["street", "neighborhood", "village"].includes(p.kind)) continue;
        if (seq.at(-1) !== p.city) seq.push(p.city);
      }
      if (seq.length < 2) continue;
      if (seq[0] === roles.from && seq[1] === dest) return yes(`נוסעת ל${dest} (מ${roles.from}, וממשיכה ל${roles.to})`);
      break;
    }
    return no(`${dest} מופיעה כמוצא ולא כיעד`);
  }

  function rideMatchesOne(text, state, groupName = "") {
    const yes = (reason) => ({ ok: true, reason });
    const no = (reason) => ({ ok: false, reason });

    // ניקוי חתימת תחנה וקישורים כדי ששם התחנה בתחתית ההודעה לא יזהם את זיהוי המקומות
    text = expandShorthand(text);
    const matchText = stripStationAndLinks(text) || text;
    // "סביב חשמונאים 5": כל נסיעה שהאיסוף שלה ברדיוס, לא משנה לאן ולא משנה מאיזו עיר
    if (state.mode === "near") return nearMatcher ? nearMatcher(matchText, state, groupName) : no("חיפוש לפי מיקום לא נטען");
    const home = state.origin;
    let places = findPlaces(matchText);
    // עין כרם / הדסה הם בירושלים: מי שמחפש ירושלים מקבל גם אותם. חיפוש "עין כרם" עצמו נשאר נפרד
    if ((home === "ירושלים" || state.destination === "ירושלים") && home !== "עין כרם" && state.destination !== "עין כרם") {
      // "ים ביתר 120 / צמוד לעיכ": כשירושלים כבר כתובה בשמה, עין כרם היא שכונה ולא משנה את הכיוון
      const named = places.some((p) => p.city === "ירושלים" && p.kind === "alias");
      places = places.map((p) => (p.city === "עין כרם" ? { ...p, city: "ירושלים", ...(named ? { kind: "neighborhood" } : {}) } : p));
    }
    if (state.mode === "to") return destinationMatches(matchText, state.destination, places, groupName);
    if (state.mode !== "route") places = withoutStreetNamesakes(matchText, home, places);

    // רשימת כל הערים שזוהו בהודעה
    const detectedCities = [...new Set(places.map((p) => p.city))];
    const externalCities = detectedCities.filter((c) => c !== home);

    // "פ צפת", "ים פנימי": נסיעה פנימית של עיר אחרת לא מגיעה לחיפוש של העיר שלך, גם כשיש בה רחוב בשם דומה
    if (state.mode !== "route") {
      const otherInternal = internalCityOf(matchText);
      if (otherInternal && otherInternal !== home) return no(`נסיעה פנימית ב${otherInternal}`);
    }

    // ==========================================
    // מצב 1: פנימי בלבד (internal)
    // ==========================================
    if (state.mode === "internal") {
      const internalCheck = checkInternalRide(text, home, places, externalCities, groupName);
      if (internalCheck.ok) {
        return yes(internalCheck.reason);
      }
      return no(internalCheck.reason);
    }

    // ==========================================
    // מצב 2: בתוך ומחוץ לעיר (city_all או reduce / צמצום)
    // ==========================================
    if (state.mode === "city_all" || state.mode === "reduce") {
      // "ים פנימי 80 / עין כרם לזכרון משה": פנימי מפורש של העיר בראש ההודעה
      if (internalCityOf(matchText) === home) return yes(`${home} (בתוך העיר): הוגדר מפורשות כפנימי`);
      // 1. האם זו נסיעה פנימית בעיר?
      const internalCheck = checkInternalRide(text, home, places, externalCities, groupName);
      if (internalCheck.ok) {
        return yes(`${home} (בתוך העיר): ${internalCheck.reason}`);
      }

      // 2. האם זו נסיעה שיוצאת מעיר הבית לכל יעד בינעירוני?
      const roles = resolveRoles(places, matchText);
      // עיר הבית מופיעה רק כרחוב, ובנסיעה כתובות ערים אחרות בשמן: הרחוב שייך לעיר אחרת
      const homeStrong = places.some((p) => p.city === home && (p.kind !== "street" || !p.il));
      if (!homeStrong && places.some((p) => p.kind === "alias" && p.city !== home)) {
        return no(`${home} מופיעה רק כשם רחוב, והנסיעה בין ערים אחרות`);
      }
      if (roles.cities.includes(home)) {
        // הגנה 1: אם ההודעה פותחת בכינוי מובהק של עיר אחרת (כמו "בב 70" או "שמש 50"),
        // עיר המוצא היא אותה עיר ולא עיר הבית! (חריג: נסיעות קו ים-שמש המבוקשות ביותר)
        // "בתוך ומחוץ לעיר" = רק נסיעות שיוצאות מהעיר. "ים שמש" (מירושלים לבית שמש) לא נכנסת
        const firstAlias = places.find((p) => p.kind === "alias");
        if (firstAlias && firstAlias.start <= 1 && firstAlias.city !== home) {
          return no(`ההודעה פותחת בכינוי של עיר אחרת (${firstAlias.city})`);
        }

        // הגנה 2: בדיקת מחיר מינימלי לנסיעות בינעירוניות רחוקות (כמו ירושלים-בני ברק ב-70 ש"ח)
        const price = extractPrice(text);
        if (roles.to && roles.to !== home && isDistantRoute(home, roles.to) && price && price <= CHEAP_LONG_RIDE && !PARCEL.test(normalizeText(matchText))) {
          return no(`נפסל מיציאה מ${home}: מחיר נמוך (${price} ש"ח) לנסיעה בינעירונית ל-${roles.to}`);
        }

        // "ים 100 / גבעון החדשה למאה שערים": מיישוב אחר אל תוך העיר
        const inward = places.findIndex((p) => p.city === home && p.kind !== "alias" && p.role === "to");
        const village = places[inward - 1];
        if (inward > 0 && roles.cities.length === 2 && village.kind === "village" && village.city !== home && village.role !== "to" && village.end === places[inward].start - 1) {
          return no(`נוסעת מ${village.city} אל תוך ${home}`);
        }

        if (roles.from === home) {
          return yes(`${home} (מחוץ לעיר): יוצאת ל${roles.to || "יעד חיצוני"}`);
        } else if (roles.to === home) {
          return no(`${home} מופיעה כיעד ולא כמוצא (נסיעה נכנסת)`);
        }
      }

      return no(`לא זוהתה נסיעה פנימית ולא יציאה מ${home}`);
    }

    // ==========================================
    // מצב 3: יוצא מעיר לכל יעד (from)
    // ==========================================
    if (state.mode === "from") {
      const roles = resolveRoles(places, matchText);
      if (!roles.cities.includes(home)) return no(`${home} לא מופיעה בהודעה`);
      if (roles.from !== home) return no(`${home} מופיעה כיעד ולא כמוצא (נסיעה נכנסת)`);
      return yes(`יוצאת מ${home}`);
    }

    // ==========================================
    // מצב 4: מסלול ישיר (route: למשל בית שמש לירושלים)
    // ==========================================
    if (state.mode === "route") {
      const dest = state.destination;
      const roles = resolveRoles(places, matchText);
      // "פנימי שמש", "פ בב": נסיעה בתוך עיר, לא מעיר לעיר
      const declared = internalCityOf(matchText);
      if (declared) return no(`נסיעה פנימית ב${declared}, לא מעיר לעיר`);

      if (!roles.cities.includes(home)) return no(`עיר מוצא (${home}) לא מופיעה בהודעה`);
      if (!roles.cities.includes(dest)) return no(`עיר יעד (${dest}) לא מופיעה בהודעה`);

      // נסיעה פנימית נפסלת במסלול בין-עירוני
      if (externalCities.length === 0) {
        return no(`נפסל ממסלול: זוהתה נסיעה פנימית`);
      }

      // בדיקת כיוון מחמירה
      if (STRICT_DIRECTION && !(roles.from === home && roles.to === dest)) {
        // "שמש ים לגבעז": בשורה הראשונה עם ערים, המוצא ואחריו מיד היעד (כשמות ערים, לא רחוב),
        // והנסיעה ממשיכה הלאה. מתאים גם למי שמחפש רק עד היעד
        if (roles.from === home) {
          for (const line of String(matchText).split("\n")) {
            const seq = [];
            for (const p of findPlaces(line)) {
              if (["street", "neighborhood", "village"].includes(p.kind)) continue;
              if (seq.at(-1) !== p.city) seq.push(p.city);
            }
            if (seq.length < 2) continue;
            if (seq[0] === home && seq[1] === dest) {
              return yes(`מסלול מ${home} ל${dest}${roles.to && roles.to !== dest ? ` (וממשיכה ל${roles.to})` : ""}`);
            }
            break;
          }
        }
        return no(`הכיוון הפוך: מוצא ${roles.from || "לא זוהה"}, יעד ${roles.to || "לא זוהה"}`);
      }

      return yes(`מסלול מ${home} ל${dest}`);
    }

    return no("מצב חיפוש לא מוכר");
  }

  return { commandPlaces,
    findPlaces,
    internalCityOf,
    resolveRoles,
    parseDriverCommand,
    rideMatches,
    detectInternalTransitionBeitShemesh,
    detectInternalTransitionJerusalem,
  };
}

let instance = null;
function get() {
  if (!instance) {
    const load = (name) => JSON.parse(readFileSync(new URL(`./${name}`, import.meta.url), "utf8"));
    let il = null;
    try {
      il = load("places-il.json");
    } catch (e) {}
    instance = createMatcher(load("cities.json"), load("streets-full.json"), il);
  }
  return instance;
}

export const parseDriverCommand = (text) => get().parseDriverCommand(text);
export const rideMatches = (text, state, groupName = "") => get().rideMatches(text, state, groupName);
export const findPlaces = (text) => get().findPlaces(text);
// "פ שמש", "ים פנימי" בראש ההודעה: העיר של הנסיעה הפנימית, או null
export const internalCityOf = (text) => get().internalCityOf(text);
export const detectInternalTransitionBeitShemesh = (text) => get().detectInternalTransitionBeitShemesh(text);
export const detectInternalTransitionJerusalem = (text) => get().detectInternalTransitionJerusalem(text);

export function matchesAnySearch(rideText, userSearchState, groupName = "") {
  if (!userSearchState || !userSearchState.active) {
    return { ok: false, reason: "אין חיפוש פעיל" };
  }
  const searches = Array.isArray(userSearchState.searches) && userSearchState.searches.length > 0
    ? userSearchState.searches
    : [userSearchState];

  let last = "";
  for (const s of searches) {
    const verdict = get().rideMatches(rideText, s, groupName);
    if (verdict.ok) {
      return {
        ok: true,
        reason: verdict.reason,
        matchedSearch: s,
      };
    }
    last = verdict.reason;
  }
  // הסיבה האמיתית נשמרת בלוג, כדי שאפשר יהיה לבדוק אחר כך נסיעות שנדחו
  return { ok: false, reason: `לא תואם לאף אחד מהחיפושים הפעילים${last ? `: ${last}` : ""}` };
}

export const CITY_ALIAS_MAP = {
  "שמש": "בית שמש",
  "בש": "בית שמש",
  "בית שמש": "בית שמש",
  "ים": "ירושלים",
  "ירו": "ירושלים",
  "ירושלים": "ירושלים",
  "מירון": "מירון",
  "בב": "בני ברק",
  "בני ברק": "בני ברק",
  "מוע": "מודיעין עילית",
  "ספר": "מודיעין עילית",
  "קרית ספר": "מודיעין עילית",
  "מודיעין עילית": "מודיעין עילית",
  "תא": "תל אביב",
  "תל אביב": "תל אביב",
  "נתבג": "נתב\"ג",
  "שדה": "נתב\"ג",
  "ביתר": "ביתר עילית",
  "ביתר עילית": "ביתר עילית",
  "אלעד": "אלעד",
  "אשדוד": "אשדוד",
  "סבא": "כפר סבא",
  "כפר סבא": "כפר סבא",
  "פת": "פתח תקווה",
  "פתח": "פתח תקווה",
  "פתח תקווה": "פתח תקווה",
  "ראשון": "ראשון לציון",
  "ראשלצ": "ראשון לציון",
  "ראשון לציון": "ראשון לציון",
  "גבעז": "גבעת זאב",
  "גבעת זאב": "גבעת זאב",
  "גת": "קריית גת",
  "קרית גת": "קריית גת",
  "טלז": "טלזסטון",
  "טלזסטון": "טלזסטון",
  "חיפה": "חיפה",
  "טבריה": "טבריה",
  "צפת": "צפת",
  "רחובות": "רחובות",
  "חולון": "חולון",
  "בת ים": "בת ים",
  "לוד": "לוד",
  "רמלה": "רמלה",
  "עפולה": "עפולה",
  "נתיבות": "נתיבות",
  "רכסים": "רכסים",
  "קוממיות": "קוממיות",
  "יסודות": "יסודות",
  "כפר קאסם": "כפר קאסם",
  "קסם": "כפר קאסם",
  "נווה דניאל": "נווה דניאל",
  "נוה דניאל": "נווה דניאל",
  "בית חנן": "בית חנן",
  "עיכ": "עין כרם",
  "עין כרם": "עין כרם",
  "בית חלקיה": "בית חלקיה",
  "חזון יחזקאל": "חזון יחזקאל",
  "אלומה": "חזון יחזקאל",
};

// ---------- חיפוש לפי יעד: "יעד ים", "פנוי יעד שמש", "פ יעד בב" ----------
// נוסח נפרד עם המילה "יעד", כדי שלא ישנה שום פקודה קיימת ("פנוי שמש", "פנוי לשמש" נשארים כמו שהיו)
const DEST_CMD_RE = /^(?:(?:פנוי|פ)\s+)?(?:ל?יעד)\s+(.+)$/;

// עיר (או יישוב) שהביטוי כולו הוא השם שלה. לא רחוב ולא שכונה
function placeCity(phrase) {
  if (!phrase) return null;
  if (Object.hasOwn(CITY_ALIAS_MAP, phrase)) return CITY_ALIAS_MAP[phrase];
  const words = phrase.split(" ").length;
  const whole = findPlaces(phrase).find((p) => p.start === 0 && p.end === words - 1 && (p.kind === "alias" || p.kind === "village"));
  return whole?.city || null;
}

// { mode: "to", destination } כשההודעה היא חיפוש לפי יעד, אחרת null
export function parseDestinationCommand(rawText) {
  const m = normalizeText(rawText).match(DEST_CMD_RE);
  if (!m) return null;
  const rest = m[1].replace(/^(?:ל|אל)\s+/, "").trim();
  // "יעד לים", "יעד לבית שמש" (אבל "יעד לוד" הוא לוד)
  const city = placeCity(rest) || (/^ל/.test(rest) ? placeCity(rest.slice(1)) : null);
  if (!city) return null;
  return { mode: "to", origin: null, destination: city, displayText: `🎯 ל${city} (מכל מקום)` };
}

// עיר שנכתבה בשמה קובעת, לפני שכונה או רחוב של עיר אחרת: "פנוי רמות בית שמש" = בית שמש, לא רמות שבירושלים
const mainPlace = (places) => places.find((p) => p.kind !== "neighborhood" && p.kind !== "street") || places[0];

export function processDriverCommand(rawText) {
  const raw = String(rawText || "").trim();
  const norm = normalizeText(raw);

  const dest = parseDestinationCommand(raw);
  if (dest) return dest;

  // 1. האם יש פקודת מסלול מקוצרת עם שני כינויים שונים? (למשל: "פ ים שמש", "ים שמש", "פנוי שמש בב")
  const cleanCmd = norm.replace(/^(?:פ|פנוי)\s+/, "");
  for (const [a1, c1] of Object.entries(CITY_ALIAS_MAP)) {
    for (const [a2, c2] of Object.entries(CITY_ALIAS_MAP)) {
      if (c1 === c2) continue;
      const routeRe = new RegExp(`^${a1}\\s+(?:ל|אל|\\-|>|)?${a2}$`);
      if (routeRe.test(cleanCmd)) {
        return { mode: "route", origin: c1, destination: c2, displayText: `${c1} ⬅️ ${c2}` };
      }
    }
  }

  // 2. האם יש פקודת פנימי מפורשת? (חובה שתכיל "פנימי" או קיצור פנימי מובהק כמו "פנוי שמש פנימי", "שמש פנימי", "פנוי פ שמש", "פ פ שמש")
  const isExplicitInternalCmd = /(^|\s)פנימי(\s|$)/.test(norm) ||
    /^(?:פ|פנוי)\s+פ\s+/.test(norm) ||
    /^(?:פ|פנוי)\s+[א-ת\s]+\s+פ$/.test(norm) ||
    /^[א-ת\s]+\s+פ$/.test(norm);

  if (isExplicitInternalCmd) {
    const cleanWithoutInternal = cleanCmd
      .replace(/(^|\s)פנימי(\s|$)/g, " ")
      .replace(/^פ\s+/, "")
      .replace(/\s+פ$/, "")
      .replace(/\bפ\b/g, " ")
      .trim();
    let city = CITY_ALIAS_MAP[cleanWithoutInternal];
    if (!city) {
      const places = findPlaces(cleanWithoutInternal.length > 0 ? cleanWithoutInternal : raw);
      city = mainPlace(places)?.city || "בית שמש";
    }
    return { mode: "internal", origin: city, destination: null, displayText: `${city} (פנימי בלבד)` };
  }

  // 3. עיר יחידה ללא המילה "פנימי": "פנוי ים", "פנוי שמש", "פנוי מירון", "פ ים", "שמש", "ים", "מירון", "שמש צמצם"
  // חיפוש בתוך ומחוץ לעיר כאחד!
  let singleCity = CITY_ALIAS_MAP[cleanCmd.replace(/(^|\s)(צמצם|צמצום)(\s|$)/g, "").trim()];
  if (!singleCity) {
    const places = findPlaces(raw);
    singleCity = mainPlace(places)?.city || (raw.length > 0 ? raw : "בית שמש");
  }

  // לא זוהתה שום עיר ("פנוי", "פנוי תפרח"): חיפוש כזה לעולם לא היה מוצא נסיעה. מי שקורא מבקש מהנהג שם אחר
  const unknown = singleCity === raw && raw.length > 0 && !findPlaces(raw).length;
  return { mode: "city_all", origin: singleCity, destination: null, displayText: `${singleCity} (בתוך ומחוץ לעיר)`, ...(unknown ? { unknown: true } : {}) };
}

// מילים שמותר שיופיעו בפקודת חיפוש לצד שמות מקומות
const SEARCH_COMMAND_WORDS = new Set([
  "פנוי", "פ", "אני", "מחפש", "מחפשת", "חפש", "תחפש", "לי", "נסיעה", "נסיעות",
  "פנימי", "פנימית", "פנימיות", "צמצם", "צמצום", "בלבד", "רק", "גם", "וגם", "הכל", "כל",
  "עכשיו", "בבקשה", "יוצא", "ויוצא", "יציאה", "החוצה", "בתוך", "ומחוץ", "לעיר",
  "מ", "ל", "ב", "ו", "אל", "עד", "או",
]);

// האם הודעה של נהג היא פקודת חיפוש, ולא משפט שבמקרה יש בו שם של עיר.
// "פנוי ..." ו-"פ ..." הן פקודות מפורשות. בכל צורה אחרת כל מילה חייבת להיות מקום או מילת חיפוש.
export function isSearchCommand(rawText) {
  const norm = normalizeText(rawText);
  if (norm === "פנוי" || /^(?:פנוי|פ) /.test(norm)) return true;
  if (!/[?؟]/.test(String(rawText)) && parseDestinationCommand(rawText)) return true;

  const hasKeyword = /(^| )(?:פנימי|צמצם|צמצום)( |$)/.test(norm) || / פ$/.test(norm);
  const looksLikeSearch = /מחפש|צמצם|פנימי| פ$/.test(norm) ||
    /^(?:בית )?שמש|^(?:ים|בב)$|ירושלים|מירון|בני ברק|מודיעין עילית|תל אביב|ביתר|אלעד|אשדוד|צפת|טבריה|חיפה|נתבג$/.test(norm);
  if (!looksLikeSearch || /[?؟]/.test(String(rawText))) return false;

  const tokens = norm.split(" ");
  const isPlace = new Array(tokens.length).fill(false);
  for (const p of findPlaces(norm)) {
    // רחוב של מילה אחת הוא לרוב מילה רגילה ("שלום"), ונחשב מקום רק ליד מילת חיפוש
    if (p.kind === "street" && p.start === p.end && !hasKeyword) continue;
    for (let i = p.start; i <= p.end; i++) isPlace[i] = true;
  }
  // שמות וכינויים, גם עם אות שימוש אחת: "ים", "לבב", "בגוש עציון"
  const { commandPlaces } = get();
  const known = (name) => Object.hasOwn(CITY_ALIAS_MAP, name) || commandPlaces.has(name);
  for (let i = 0; i < tokens.length; i++) {
    for (let len = Math.min(6, tokens.length - i); len > 0; len--) {
      const phrase = tokens.slice(i, i + len).join(" ");
      if (known(phrase) || (/^[בלמו]/.test(phrase) && known(phrase.slice(1)))) {
        isPlace.fill(true, i, i + len);
        break;
      }
    }
  }

  return (hasKeyword || isPlace.includes(true)) && tokens.every((t, i) => isPlace[i] || SEARCH_COMMAND_WORDS.has(t));
}

// ---------- עצירת חיפוש ----------
const STOP_WORDS = new Set(["תפוס", "עצור", "סגור"]);
// מה מותר לפני מילת העצירה ("אני תפוס", "תודה תפוס"), ולא "הכביש סגור" / "לא תפוס"
const STOP_BEFORE = new Set([
  "אני", "אנחנו", "כרגע", "עכשיו", "עכשו", "כבר", "אוקי", "אוקיי", "טוב", "תודה", "רבה",
  "בבקשה", "היי", "אחי", "בוט", "יאללה", "מצב", "די", "נא",
]);
// מה מותר אחריה ("עצור את כל החיפושים", "סגור הכל")
const STOP_AFTER = new Set([
  ...STOP_BEFORE, ...STOP_WORDS,
  "את", "חיפוש", "החיפוש", "חיפושים", "החיפושים", "הכל", "כל", "נסיעות", "הנסיעות", "סריקה", "הסריקה",
  "לי", "רגע", "שנייה", "שניה", "בינתיים", "היום", "להיום", "בנסיעה", "חצי", "שעה", "שעתיים",
]);
const STOP_UNTIL = new Set(["הערב", "בערב", "הבוקר", "בבוקר", "הצהריים", "הלילה", "מחר", "סוף", "היום", "שעה"]);

export function hasStopWord(rawText) {
  return normalizeText(rawText).split(" ").some((t) => STOP_WORDS.has(t));
}

// עצירה רק כשכל ההודעה היא פקודה, לא כשהמילה מופיעה בתוך משפט
export function isStopCommand(rawText) {
  if (/[?؟]/.test(String(rawText))) return false;
  const tokens = normalizeText(rawText).split(" ");
  const at = tokens.findIndex((t) => STOP_WORDS.has(t));
  if (at < 0 || !tokens.slice(0, at).every((t) => STOP_BEFORE.has(t))) return false;
  const after = tokens.slice(at + 1);
  const until = after.indexOf("עד");
  const main = until < 0 ? after : after.slice(0, until);
  const time = until < 0 ? [] : after.slice(until + 1);
  if (until >= 0 && !time.length) return false;
  return main.every((t) => STOP_AFTER.has(t)) && time.every((t) => STOP_UNTIL.has(t) || /^\d{1,4}$/.test(t));
}

// ---------- "לבקש פה" + מספר ----------
// בין הנוסח למספר מותרים רק סימנים, אימוג'י, ירידת שורה ומילות הפניה. לא משפט אחר (שיכול להוביל למספר של לקוח).
// איך לפנות: "בפון", "בפלאפון", "בטל", "בוואצאפ", "בהודעה"... (עם ב/ל או בלי)
const REQUEST_VIA =
  "[בל]?(?:מספר|מס|נייד|טלפון|טל|פון|פלאפון|פלאפונ|פלא|סלולרי|סלולר|פרטי|אישי|הודעה|הודעות|סמס|צאט|צ'אט|" +
  "וו?א?(?:טס|צ|טצ)א?(?:פ|ף)?|ווטס|וואטס|וואטסאפ|ווטסאפ|ווצאפ|וואצאפ|וואצפ|ווצפ)";
const REQUEST_PHONE_RE = new RegExp(
  "(?<!\\p{L})(?<!(?:לא|אין|אל)\\s+)" +
  "(?:לבקש|לבקשה|לבקשות|לבקשת\\s+הנסיעה|בקשות|תבקשו|תבקש|בקשו|מבקשים|לפנות|לפניות|פנו|תפנו|לתפיסה|ת(?=\\s+(?:לפה|לכאן|למספר)))(?!\\p{L})" +
  "(?:[^\\p{L}\\d+]{1,20}(?:פה|לפה|כאן|לכאן|בה|רק|בלבד|אצל|שלי|את|הנסיעה|נסיעה|" + REQUEST_VIA + "|הזה|הזו|הזאת|זה|אל|ב|ל)(?!\\p{L})){0,5}" +
  "[^\\p{L}\\d+]{0,30}" +
  "(?:(?:https?:\\/\\/)?(?:wa\\.me\\/|api\\.whatsapp\\.com\\/send\\?phone=))?" +
  "((?:\\+?\\s?972[\\s.()-]{0,3}0?|\\+?0)5\\d(?:[\\s.-]{0,2}\\d){7})(?!\\d)",
  "u"
);

// המספר שהסדרן ביקש שיפנו רק אליו ("לבקש פה 05..."), בפורמט 9725XXXXXXXX. בלי נוסח כזה - null.
export function extractRequestPhone(rawText) {
  const m = String(rawText || "").match(REQUEST_PHONE_RE);
  if (!m) return null;
  return `972${m[1].replace(/\D/g, "").replace(/^972/, "").replace(/^0/, "")}`;
}

// חילוץ איש קשר/טלפון של הסדרן מתוך טקסט הנסיעה או פרטי השולח
// הסדרן ביקש לא לפנות אליו בפרטי ("לא לבקש באישי", "רק בקבוצה"), בהודעה או בשם שלו בוואטסאפ
const NO_PRIVATE_RE = /(?:לא|אין|בלי|אסור)\s*(?:ל?בקש\S*|לפנות|לשלוח|לכתוב)?\s*(?:ב|ל)?\s*(?:אישי|פרטי)|(?:לבקש|בקשות|לפנות|תגובות|תגובה)\s*(?:רק\s*)?(?:ב|ל)?קבוצה|רק\s*(?:ב|ל)?קבוצה|בקבוצה\s*בלבד|(?:ב|ל)(?:אישי|פרטי)\s*(?:לא|אסור)(?![א-ת])/;
export function noPrivateRequest(text = "", senderName = "") {
  return NO_PRIVATE_RE.test(String(text || "")) || NO_PRIVATE_RE.test(String(senderName || ""));
}

// ההפך: הסדרן ביקש לבקש רק בפרטי ("לאישי", "באישי", "רק בפרטי", "לבקש באישי") - בלי תגובה בקבוצה.
// לא כש"לא לבקש באישי", ולא כשמותר גם וגם ("באישי או בקבוצה")
// שורה שהיא רק "לאישי" / "באישי בלבד" / "רק בפרטי", או "לבקש / בקשות / פניות באישי" בתוך שורה.
// לא "בפרטי לאחר אישור" (הבקשה בקבוצה, הפרטים אחר כך)
const ASK = "(?:רק|לבקש|בקשות|פניות|לפנות|תגובות|לשלוח|בקשה)";
const PRIVATE_WORD = "(?:ב|ל)(?:אישי|פרטי)";
const PRIVATE_LINE_RE = new RegExp(`^(?:${ASK}\\s*)*${PRIVATE_WORD}(?:\\s*בלבד)?$`);
const PRIVATE_ASK_RE = new RegExp(`(?<![א-ת])${ASK}\\s*(?:רק\\s*)?${PRIVATE_WORD}(?![א-ת])(?!\\s*(?:לאחר|אחרי|אחר))`);
const EITHER_RE = /(?:או|\/)\s*(?:ב|ל)?קבוצה|(?:ב|ל)?קבוצה\s*(?:או|\/)/;
function asksPrivate(text) {
  const lines = String(text || "").split(/\n/).map((l) => l.replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim());
  return lines.some((l) => PRIVATE_LINE_RE.test(l) || PRIVATE_ASK_RE.test(l));
}
export function privateRequestOnly(text = "", senderName = "") {
  const t = String(text || "");
  const name = String(senderName || "");
  if (noPrivateRequest(t, name) || EITHER_RE.test(t)) return false;
  return asksPrivate(t) || asksPrivate(name);
}
// שורת פרסומת ("צרף את המספר לקבוצות", "מנהל קבוצה?") - מספר בה הוא לא של הסדרן
const AD_LINE_RE = /צרף|צרפו|הוסף|הוסיפו|לקבוצות|מנהל\s*קבוצה|מנהלי\s*קבוצות|לפרסום|שפע\s*של\s*עבודה|להצטרפות|הצטרפו/;

export function extractDispatcherContact(alertInfo) {
  if (!alertInfo) return null;
  const text = String(alertInfo.rawText || alertInfo.rideData?.rawText || alertInfo.rideData?.cleanedText || "")
    .split(/\r?\n/)
    .filter((line) => !AD_LINE_RE.test(line))
    .join("\n");

  // 1. חיפוש טלפון ישיר מתוך תוכן ההודעה (למשל "לבקש פה 0507787427" או "0542086154")
  if (text) {
    const matchContext = text.match(/(?:לבקש|אצל|טלפון|טל|פלאפון|סדרן|וואטסאפ|פרטי|נייד|דברו עם)[^\d\n\r]{0,15}(05\d[- ]?\d{7})/);
    if (matchContext && matchContext[1]) {
      const p = cleanPhone(matchContext[1]);
      if (p && p.length >= 9 && !isLid(p)) return p;
    }
    const matchGeneral = text.match(/(?:^|[^\d])(05\d[- ]?\d{7})(?:$|[^\d])/);
    if (matchGeneral && matchGeneral[1]) {
      const p = cleanPhone(matchGeneral[1]);
      if (p && p.length >= 9 && !isLid(p)) return p;
    }
  }

  // 2. מספר הטלפון המפוענח של השולח/סדרן
  const senderPhone = cleanPhone(alertInfo.senderPhone);
  if (senderPhone && senderPhone.length >= 9 && !isLid(senderPhone) && senderPhone !== "זמין בקבוצה") {
    return senderPhone;
  }

  // 3. JID ישיר
  if (alertInfo.senderJid && !isLid(alertInfo.senderJid)) {
    const p = cleanPhone(alertInfo.senderJid);
    if (p && p.length >= 9 && !isLid(p)) return p;
  }

  return null;
}

// יצירת אובייקט ציטוט של הודעת הנסיעה המקורית (לתגובה בקבוצה ולתגובה אישית לסדרן)
export function buildQuotedRideMessage(alertInfo) {
  if (!alertInfo) return undefined;
  const rawText = alertInfo.rawText || alertInfo.rideData?.rawText || alertInfo.rideData?.cleanedText || "";
  const origKey = alertInfo.originalMsgKey || {};
  const groupJid = alertInfo.groupJid || origKey.remoteJid;
  const participant = alertInfo.senderJid || origKey.participant || origKey.remoteJid;
  const id = origKey.id || alertInfo.msgId;

  if (!id) return undefined;

  let cleanText = rawText;
  if (!cleanText && alertInfo.originalMessage) {
    const orig = alertInfo.originalMessage;
    cleanText = orig.conversation || orig.extendedTextMessage?.text || orig.imageMessage?.caption || "נסיעה";
  }

  return {
    key: {
      remoteJid: groupJid,
      participant: participant,
      id: id,
      fromMe: false,
    },
    message: {
      conversation: cleanText || "נסיעה",
    },
  };
}

// עיצוב מספר ישראלי בצורה קריאה ונוחה לחיוג (05X-XXXXXXX)
export function formatIsraeliPhone(raw) {
  if (!raw) return "";
  let digits = String(raw).replace(/\D/g, "");
  if (digits.startsWith("972") && digits.length >= 11) {
    digits = "0" + digits.slice(3);
  }
  if (digits.length === 10 && digits.startsWith("05")) {
    return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  }
  return String(raw);
}

// חילוץ מספר טלפון מתוך טקסט הודעת הנסיעה (wa.me, אזכורי סדרן, מספרי נייד)
export function extractPhoneFromText(rawText) {
  if (!rawText) return null;
  const s = String(rawText);

  // 1. קישורי wa.me
  const waMatch = s.match(/(?:wa\.me\/(?:\+?972|0)?|api\.whatsapp\.com\/send\?phone=(?:\+?972|0)?)(5\d{8})/i);
  if (waMatch && waMatch[1]) {
    return `0${waMatch[1]}`;
  }

  // 2. מספרי טלפון ישראליים עם מילת הקשר (סדרן, טלפון, נייד, וכו')
  const ctxMatch = s.match(/(?:סדרן|טלפון|נייד|פלאפון|וואטסאפ|ווצאפ|לחיוג|פרטי|דברו|ליצירת קשר|בטל|טל)[:\s\-]*([05]\d[- ]?\d{3}[- ]?\d{4}|05\d{8})/i);
  if (ctxMatch && ctxMatch[1]) {
    const digits = ctxMatch[1].replace(/\D/g, "");
    if (digits.length === 10 && digits.startsWith("05")) return digits;
    if (digits.length === 9 && digits.startsWith("5")) return `0${digits}`;
  }

  // 3. מספרי טלפון ישראליים סטנדרטיים בטקסט (05X-XXXXXXX או 05XXXXXXXX)
  const phoneMatches = s.match(/(?:^|[^\d])(05\d[- ]?\d{3}[- ]?\d{4}|05\d{8})(?:$|[^\d])/g);
  if (phoneMatches && phoneMatches.length > 0) {
    for (const match of phoneMatches) {
      const clean = match.replace(/\D/g, "");
      if (clean.length === 10 && clean.startsWith("05")) {
        return clean;
      }
    }
  }

  // 4. מספר בינלאומי: +972 5X-XXX-XXXX או 9725XXXXXXXX
  const intlMatch = s.match(/(?:^|[^\d])(?:\+?972[- ]?)(5\d[- ]?\d{3}[- ]?\d{4}|5\d{8})(?:$|[^\d])/);
  if (intlMatch && intlMatch[1]) {
    const clean = intlMatch[1].replace(/\D/g, "");
    if (clean.length === 9 && clean.startsWith("5")) {
      return `0${clean}`;
    }
  }

  return null;
}





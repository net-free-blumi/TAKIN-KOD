// dedupe.js - מזהה שהודעת נסיעה כבר נשלחה אליך (נשלחה שוב באותה קבוצה, או הועברה לקבוצות אחרות)
// תומך בבידוד לפי נהג (Driver-Scoped Deduplication) וסינון קישורים פרסומיים כלליים

import { normalizeText } from "./matcher.js";

const URL_RE = /(?:https?:\/\/|www\.|chat\.whatsapp\.com\/|wa\.me\/|waze\.com\/|maps\.app\.goo\.gl\/|goo\.gl\/)[^\s]+/gi;
const PHONE_RE = /(?:\+?972|0)[-\s]?5\d[-\s]?\d{3}[-\s]?\d{4}/g; // נייד ישראלי
const TIME_RE = /\b\d{1,2}[:.]\d{2}\b/g;                        // 14:30
const MIN_EXACT_TEXT_LENGTH = 15;
const MIN_PRICE = 20;

function phoneDigits(raw) {
  const d = String(raw).replace(/\D/g, "");
  return d.startsWith("0") ? "972" + d.slice(1) : d;
}

export function extractPhones(text) {
  return [...new Set((String(text).match(PHONE_RE) || []).map(phoneDigits))];
}

export function extractLinks(text) {
  const links = (String(text).match(URL_RE) || []).map((u) => u.toLowerCase().replace(/[.,;!?)\]]+$/, ""));
  return [...new Set(links)];
}

// בודק האם קישור הוא ייחודי לנסיעה ספציפית (עם כרטיס/מספר הזמנה)
// מסנן קישורים פרסומיים קבועים, ערוצי טלגרם וקבוצות שמופיעים בכל הודעה
export function isUniqueRideLink(link) {
  const u = String(link).toLowerCase();

  // קישורי הזמנה מובהקים של בוטים עם מזהה נסיעה ייחודי:
  // לדוגמה: wa.me/972552732722?text=ת+908172129+gd66wp
  if (/wa\.me\/\d+\?text=[^&]*(?:[0-9]{5,})/i.test(u)) return true;
  // לדוגמה: t.me/prod_drivebot?start=t-908172129-gd66wp
  if (/t\.me\/[a-z0-9_]+bot\?start=[a-z0-9_-]+/i.test(u)) return true;

  // כל שאר הקישורים (פרסומות של דרייבוט, ערוצים, קישורי הצטרפות לקבוצות) אינם ייחודיים לנסיעה!
  return false;
}

// מחלץ מזהה כרטיס/נסיעה ייחודי מקישורי בוטים (כמו DriveBot, TaxiBot)
// פותר לחלוטין את הבעיה שכל קבוצת וואטסאפ מקבלת קוד מעקב שונה (כמו +vkvdnj מול +hwrp6k מול +3xasiz)
export function extractRideTicket(text) {
  const s = String(text || "");

  // 1. קישורי WhatsApp של בוטים: wa.me/972552732722?text=ת+973865848+vkvdnj
  const waMatch = s.match(/wa\.me\/\d+\?text=[^&\s]*?(?:[^\d\w]|^)(\d{6,12})(?:[^\d\w]|$)/i);
  if (waMatch) return waMatch[1];

  // 2. קישורי Telegram של בוטים: t.me/prod_drivebot?start=t-973865848-vkvdnj
  const tgMatch = s.match(/t\.me\/[a-z0-9_]+bot\?start=(?:[a-z0-9_-]*?)(\d{6,12})/i);
  if (tgMatch) return tgMatch[1];

  // 3. קישורי אתרים ייעודיים של בוטים
  const linkMatch = s.match(/(?:drivebot|taxibot)[^&\s]*?(?:id=|\/|t-)(\d{6,12})/i);
  if (linkMatch) return linkMatch[1];

  // 4. מזהה כרטיס מפורש בטקסט
  const textMatch = s.match(/(?:נסיעה|כרטיס|הזמנה|order|ticket|ride\s*id)[:\s#]*(\d{6,12})/i);
  if (textMatch) return textMatch[1];

  return null;
}

// מחלץ טקסט ליבה של הנסיעה (מנקה קישורים משתנים, שורות פרסומת וקודים רנדומליים של קבוצות)
export function extractCoreRideText(text) {
  return String(text || "")
    .split("\n")
    .filter((line) => {
      const l = line.trim();
      if (!l) return false;
      if (/^(?:⚠️|🔴|📌|📍|👤|🏷️|⏱️|💡|━|─|=|-)+/.test(l)) return false;
      if (
        /התחברו\s+כבר\s+עכשיו|הבוט\s+בוואטסאפ\s+ייסגר|הטלגרם\s+האדום|הוואטסאפ\s+האדום|קבוצת\s+כל\s+הנסיעות|מספרי\s+הפצה|הפצה\s+לצרף|לבקש\s+במס|ללא\s+פון|סדרן\s*:/i.test(
          l
        )
      ) {
        return false;
      }
      if (/(?:https?:\/\/|wa\.me|t\.me|drivebot\.co\.il|chat\.whatsapp\.com)/i.test(l)) return false;
      return true;
    })
    .join(" ")
    .toLowerCase()
    .replace(/[֑-ׇ]/g, "")
    .replace(/["'`´׳״“”‘’]/g, "")
    .replace(/[^א-ת0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// שורות "איך לבקש" שמשתנות בין סדרנים/קבוצות לאותה נסיעה
const ASK_LINE_RE = /לבקש|לבקשת|ללחוץ|הקישור|ווצאפ|וואטסאפ|באישי|בפרטי|ללא\s*פון|בלי\s*פון|ניתן\s*לבקש|סדרן\s*:/;
// מילים שלא משנות את הנסיעה עצמה: קיצור פנימי, זמן/זמנים, מיידי, מספר נוסעים (א1), ש/שח
const NOISE_WORDS = new Set(["פ", "פנימי", "פנים", "זמן", "זמנים", "מיידי", "מיידית", "דחוף", "ש", "שח", "שקל", "נסיעה", "קצר", "תחנה"]);

// חתימה בסוף שורה שמשתנה בין פרסומים של אותה נסיעה: "◂ שם הסדרן" בערוצי טלגרם, "👨‍💻 שם" במאוחדים
const SIGNATURE_RE = /◂|👨‍💻/u;
// שורה עד החתימה או עד "לבקש/ללא פון..." (בנסיעה בשורה אחת זה בסוף אותה שורה, ולכן לא זורקים את כל השורה)
function rideHead(line) {
  let head = String(line);
  for (const re of [SIGNATURE_RE, ASK_LINE_RE]) {
    const m = head.match(re);
    if (m) head = head.slice(0, m.index);
  }
  return head;
}

// טביעת אצבע של נסיעה: מחיר + המילים המשמעותיות לפי הסדר, בלי שעה, טלפונים, קישורים ושורות "לבקש"
// "8:20 פ שמש 80 / רמה ד להר טוב" = "פנימי שמש 80 א1 / רמה ד להר טוב זמןן". מחיר שונה = נסיעה אחרת (העלאת מחיר)
export function rideFingerprint(text) {
  const price = extractPrice(text);
  if (!price) return null;
  const words = String(text || "")
    .replace(URL_RE, " ")
    .split("\n")
    .map(rideHead)
    .join(" ")
    .replace(PHONE_RE, " ")
    .replace(/\b\d{9,}\b/g, " ")
    .replace(TIME_RE, " ")
    .replace(/[֑-ׇ]/g, "")
    .replace(/["'`´׳״“”‘’]/g, "")
    .replace(/(\d+)\s*(?:₪|ש"ח|שח|ש)(?![א-ת])/g, "$1")
    .replace(/[^א-ת0-9\s]/g, " ")
    .replace(/([א-ת])\1{2,}/g, "$1") // זמןןן -> זמן, זמניםםםם -> זמנים
    .replace(/([ןםך])\1+/g, "$1")
    .split(/\s+/)
    .filter((w) => w && !NOISE_WORDS.has(w) && !/^א\d$/.test(w) && !/^\d$/.test(w));
  const uniq = [...new Set(words)]; // הסדר נשמר: "רמה ד לרמה ב" ≠ "רמה ב לרמה ד"
  const meaningful = uniq.filter((w) => !/^\d+$/.test(w));
  if (meaningful.length < 2) return null;
  return `${price}|${uniq.join(" ")}`;
}

export function extractPrice(text) {
  const cleaned = String(text).replace(URL_RE, " ").replace(PHONE_RE, " ").replace(TIME_RE, " ").replace(/\d{6,}/g, " ");

  // תמיכה ב-₪, ש"ח, שח, שקל וקיצור "ש" (למשל: "50ש", "60 שח")
  const withCurrency = cleaned.match(/(?<!\d)(\d{2,3})(?!\d)\s*(?:₪|שח|ש"ח|שקל|ש(?!\w))/);
  if (withCurrency && +withCurrency[1] >= MIN_PRICE) return +withCurrency[1];

  const re = /(?<!\d)(\d{2,3})(?!\d)(\s*(?:דק|דקות|דקה|שעות|שעה|קמ|ק"מ|km))?/gi;
  let m;
  while ((m = re.exec(cleaned))) {
    if (m[2]) continue;
    if (/שעה\s*$/.test(cleaned.slice(Math.max(0, m.index - 6), m.index))) continue;
    if (+m[1] >= MIN_PRICE) return +m[1];
  }
  return null;
}

// windowFor(driverScope): חלון לכל נהג בנפרד (במילישניות), או null לברירת המחדל
export function createDeduper(findPlaces, { windowMs = 5 * 60 * 1000, windowFor = null } = {}) {
  const seen = new Map();

  function keysFor(text, driverScope = "") {
    const keys = [];
    const prefix = driverScope ? `${driverScope}:` : "";
    // אותה נסיעה מוואטסאפ ומטלגרם לאותו נהג: המפתחות החזקים (מספר נסיעה, קישור, טקסט זהה, טביעת אצבע)
    // משותפים לשני המקורות. "רחוב + מחיר" נשאר נפרד לכל מקור, כדי לא לחסום נסיעה אחרת
    const shared = driverScope ? `${String(driverScope).replace(/^tg_/, "")}:` : "";

    // 1. מזהה כרטיס נסיעה ייחודי מקישורי בוטים (מזהה זהה בין קבוצות שונות!)
    const ticket = extractRideTicket(text);
    if (ticket) {
      // אותו מספר נסיעה במחיר אחר ("70" ואז "80"): הסדרן עדכן מחיר, והנהג צריך לראות את החדש
      keys.push({ key: `${shared}ticket:${ticket}|${extractPrice(text) || ""}`, label: `אותו מספר נסיעה (${ticket}) מקבוצות שונות` });
    }

    // 2. קישור נסיעה ייחודי ישיר
    for (const link of extractLinks(text)) {
      if (isUniqueRideLink(link)) {
        keys.push({ key: `${shared}link:${link}|${extractPrice(text) || ""}`, label: "אותו קישור הזמנה ייחודי" });
      }
    }

    // 3. טקסט ליבה נקי (זהה גם כשהסיומת של הקישור או האימוג'ים שונים בין קבוצות)
    const coreText = extractCoreRideText(text);
    if (coreText.length >= 12) {
      keys.push({ key: `${shared}core:${coreText}`, label: "אותם פרטי נסיעה בדיוק (בלי קישורים משתנים)" });
    }

    // 4. טקסט גולמי מנורמל
    const norm = normalizeText(text);
    if (norm.length >= MIN_EXACT_TEXT_LENGTH) {
      keys.push({ key: `${shared}text:${norm}`, label: "אותה הודעה בדיוק" });
    }

    // 5. אותה נסיעה בניסוח קצת שונה (שעה בהתחלה, "פ"/"פנימי", טלפון הסדרן, "לבקש פה", זמןן)
    const fp = rideFingerprint(text);
    if (fp) keys.push({ key: `${shared}fp:${fp}`, label: "אותה נסיעה בניסוח קצת שונה (אותו מחיר ואותם מקומות)" });

    // 6. רחובות + מחיר
    const price = extractPrice(text);
    const phones = extractPhones(text);
    const places = findPlaces ? findPlaces(text) : [];
    const streets = [...new Set(places.filter((p) => p.kind === "street").map((p) => p.phrase))].sort();

    const phoneTag = phones.length ? `|${phones.join(",")}` : "";
    if (price) {
      if (streets.length) {
        for (const s of streets) {
          keys.push({ key: `${prefix}street:${price}|${s}${phoneTag}`, label: `אותו מחיר (${price}) ואותו רחוב (${s})` });
        }
      }
    }

    // בדיקת טלפון+מחיר בלבד הוסרה: טלפון בהודעה הוא מספר הסדרן שמפרסם עשרות נסיעות שונות באותו מחיר!
    return keys;
  }

  return {
    // ref: מה לזכור על הפעם הראשונה (למשל מאיזו קבוצה ואיזו התראה). בכפילות חוזר ה-ref של הראשונה
    check(text, driverScope = "", now = Date.now(), ref = null) {
      for (const [k, v] of seen) if (now - v.at > v.win) seen.delete(k);
      const win = (windowFor && windowFor(driverScope)) || windowMs;
      const keys = keysFor(text, driverScope);
      const hit = keys.find((k) => seen.has(k.key));
      const firstRef = hit ? seen.get(hit.key).ref : ref;
      for (const k of keys) seen.set(k.key, { at: now, win, ref: seen.get(k.key)?.ref ?? firstRef });
      return hit ? { duplicate: true, reason: hit.label, ref: firstRef } : { duplicate: false, reason: "", ref };
    },
    clear() {
      seen.clear();
    },
    get size() {
      return seen.size;
    },
  };
}

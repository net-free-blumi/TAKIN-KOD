// הגבלת שרשראות ישנות בסשן ההצפנה מול כל מכשיר (session).
//
// בכל פעם שהשיחה "מחליפה כיוון" (הוא כותב, אנחנו עונים, הוא כותב) נוצרת שרשרת מפתחות חדשה.
// libsignal 6.0.0 ב-JavaScript לא מוחק אף פעם את הישנות. ב-Signal המקורי נשמרות רק 5 האחרונות.
// נמדד בשרת 31.12.2026: סשן אחד הגיע ל-80,318 שרשראות (קובץ של 8.6MB). בכל הודעה הוא נטען כולו, נבנה מחדש
// ונכתב לדיסק, כ-25 פעמים בדקה. כמה סשנים כאלה מילאו את הזיכרון והבוט נפל (JavaScript heap out of memory).
//
// הפתרון: בכל שמירה נשארות השרשראות החדשות בלבד, ותמיד השתיים שבשימוש עכשיו (שליחה וקבלה).
// סשן מנופח מתכווץ לבד בהודעה הבאה. הפורמט זהה, ולכן אין צורך בחיבור מחדש ואפשר לחזור לגרסה קודמת.
import { createRequire } from "module";

const require = createRequire(import.meta.url);

export const MAX_CHAINS = 50; // פי 10 מ-Signal, בשביל הודעות שמגיעות באיחור

export function pruneChains(entry, chains, max = MAX_CHAINS) {
  const ids = Object.keys(chains); // לפי סדר ההוספה: החדשות בסוף
  if (ids.length <= max) return chains;
  const ratchet = entry.currentRatchet;
  const keep = new Set(ids.slice(-max));
  for (const key of [ratchet?.lastRemoteEphemeralKey, ratchet?.ephemeralKeyPair?.pubKey]) if (key) keep.add(key.toString("base64"));
  const out = {};
  for (const id of ids) if (keep.has(id)) out[id] = chains[id];
  return out;
}

export function installSessionChainLimit(max = MAX_CHAINS) {
  const SessionRecord = require("libsignal/src/session_record.js");
  const proto = Object.getPrototypeOf(SessionRecord.createEntry());
  if (proto.__chainLimit) return;
  proto.__chainLimit = max;
  // נקרא לכל סשן ברשומה בכל שמירה (SessionRecord.serialize)
  const original = proto._serialize_chains;
  proto._serialize_chains = function (chains) {
    return original.call(this, pruneChains(this, chains, max));
  };
}

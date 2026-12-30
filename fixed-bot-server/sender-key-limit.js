// הגבלת מפתחות ישנים במפתח הקבוצה של כל שולח (sender-key).
//
// הבעיה: Baileys שומר מפתח נפרד לכל מספר הודעה שחסר אצל השולח. חסרים נוצרים כשמדלגים על מצבור ישן (הפעלה מחדש, ניתוק),
// וגם בלי דילוג: בוט ששולח דרך Baileys מקדם את המונה ב-2 בכל הודעה, כך שכל הודעה שלו משאירה מפתח מיותר אחד.
// זה מצטבר עד 2000 מפתחות לכל שולח בכל קבוצה (וכפול 5 כשהשולח החליף מפתח), ולא נמחק, כי ההודעות האלה לא יגיעו.
// בכל הודעה חדשה של אותו שולח כל הרשומה מפוענחת מ-JSON ונכתבת שוב: נמדד 21ms עם 2000 מפתחות ו-130ms עם 10,000,
// לעומת 0.04ms ברשומה נקייה. זה זמן שבו הבוט לא עושה שום דבר אחר.
//
// המפתחות האלה גם לא שימושיים: ב-Baileys rc14 ה-seed שלהם חוזר מ-JSON כאובייקט ולא כ-Buffer, והפענוח איתם נכשל תמיד.
//
// הפתרון: נשמרים רק האחרונים. רשומה מנופחת מתנקה לבד בהודעה הבאה של השולח. המפתח הפעיל לא משתנה,
// ולכן אין צורך בחיבור מחדש, והפורמט זהה (אפשר לחזור לגרסה קודמת).
import { SenderKeyState } from "@whiskeysockets/baileys/lib/Signal/Group/sender-key-state.js";

export const MAX_SKIPPED_KEYS = 20;

export function installSenderKeyLimit(max = MAX_SKIPPED_KEYS) {
  const proto = SenderKeyState.prototype;
  if (proto.__skippedKeysLimit) return;
  proto.__skippedKeysLimit = max;
  // נקרא לכל מצב של הרשומה בכל שמירה (SenderKeyRecord.serialize)
  const getStructure = proto.getStructure;
  proto.getStructure = function () {
    const structure = getStructure.call(this);
    const keys = structure.senderMessageKeys;
    // המפתחות נוספים לפי הסדר, ולכן האחרונים ברשימה הם החדשים
    if (keys?.length > max) structure.senderMessageKeys = keys.slice(-max);
    return structure;
  };
}

// bot-ui.js - כל המסכים של הבוט בוואטסאפ במקום אחד (טקסט + כפתורים + תפריט נפתח)
import { registerCommands } from "./bot-texts.js";
//
// כרטיס = { text, buttons?, menu?: { label, sections } }. השליחה ב-sendCard (interactive.js).
// כללים:
// - נסיעות מקלידים ידנית. אין בתפריטים כפתורים של ערים / מסלולים.
// - מזהה של כפתור הוא תמיד פקודה בעברית שאפשר גם להקליד (normalizeText מוחק לטינית וסימנים).
// - מקסימום 3 פריטים לחיצים בהודעה. כותרות עד 24 תווים, תיאור עד 72.

export const CMD = {
  menu: "תפריט",
  stop: "תפוס",
  searches: "החיפושים שלי",
  howSearch: "איך מחפשים",
  howClaim: "איך תופסים",
  guide: "מדריך",
  connections: "חיבורים",
  connect: "חבר אותי",
  newCode: "קוד חדש",
  connectHelp: "עזרה בחיבור",
  telegram: "מדריך טלגרם",
  connectTelegram: "חבר טלגרם",
  telegramBot: "בוט טלגרם",
  disconnect: "נתק",
  disconnectWa: "נתק וואטסאפ",
  disconnectTg: "נתק טלגרם",
  add: "הוסף",
  replace: "החלף",
  cancel: "ביטול",
  requestStatus: "סטטוס בקשה",
  removeSearch: "הסר חיפוש",
  publish: "הפצה",
  howPublish: "איך מפיצים",
  publishLists: "רשימות הפצה",
  allGroups: "הקבוצות שלי",
  publishSend: "שלח הפצה",
  publishCancel: "בטל הפצה",
  publishResume: "המשך הפצה",
  publishStop: "עצור הפצה",
  publishGive: "תן נסיעה",
  publishShared: "קבוצות משותפות",
  publishTaken: "נ לשאר",
  publishJob: "הפצה",
  myJobs: "ההפצות שלי",
  publishAgain: "הפץ שוב",
  publishEdit: "ערוך הפצה",
  publishDelete: "מחק הפצה",
  publishDone: "ביצע",
  publishCancelled: "לא לקח",
  publishDismiss: "הסר מבקש",
  publishRestore: "החזר מבקש",
  publishThanks: "שלח תודה",
  publishClose: "סגור הפצה",
  publishSettings: "הגדרות הפצה",
  fees: "עמלות",
  feePaid: "שולמה עמלה",
  feeUnpaid: "לא שולמה עמלה",
  feeRemind: "תזכורת עמלה",
  feeRemindAll: "תזכורת לכולם",
  feeMonth: "סיכום עמלות",
  feeAuto: "תזכורת אוטומטית",
  debtors: "חובות",
  debtor: "חוב",
  settleDebt: "סגור חוב",
  remindDebt: "תזכורת חוב",
  waiveFee: "ויתור עמלה",
  unwaiveFee: "בטל ויתור",
  listAnswer: "רשימה",
  app: "אפליקציה",
};

// דף ההורדה באתר: מוריד תמיד את הגרסה האחרונה של אפליקציית הנהגים
export const APP_PAGE_URL = process.env.APP_PAGE_URL || "https://nsiot.vercel.app/app";
// הורדה מגוגל פליי: הנהג מצטרף לבד לקבוצת גוגל של הבודקים, ואז מתקין. גוגל לא מאפשרת לבוט להוסיף מיילים.
// approved: רק נהג שהמנהל אישר מקבל את הקישורים (כלל של הבעלים). בלי approved: true אין קישור.
// כבוי כל עוד אין PLAY_GROUP_URL ב-.env (למשל https://groups.google.com/g/<שם הקבוצה>)
export const PLAY_TEST_URL = "https://play.google.com/apps/testing/com.blumi.nahagim";
export function playSteps(approved, groupUrl = process.env.PLAY_GROUP_URL) {
  if (approved !== true) return "";
  if (!/^https:\/\/groups\.google\.com\/g\/[\w-]+$/.test(groupUrl || "")) return "";
  return (
    `▶️ *התקנה מגוגל פליי, פעם אחת:*\n` +
    `1️⃣ נכנסים לקבוצה ולוחצים *הצטרפות לקבוצה*:\n${groupUrl}\n` +
    `2️⃣ מאשרים כאן ומתקינים:\n${PLAY_TEST_URL}\n` +
    `_בשני הקישורים עם אותו חשבון גוגל שבטלפון. אם הקישור השני עוד לא עובד, מנסים שוב מאוחר יותר._\n\n`
  );
}

// פקודה (אחרי normalizeText) -> מסך
const SCREEN_ALIASES = {
  menu: [CMD.menu, "menu", "עזרה", "סטטוס"],
  searches: [CMD.searches, "חיפושים"],
  howSearch: [CMD.howSearch],
  howClaim: [CMD.howClaim],
  guide: [CMD.guide, "הוראות", "מדריך שימוש", "guide"],
  connections: [CMD.connections, "סטטוס טלגרם", "מצב טלגרם"],
  connectHelp: [CMD.connectHelp],
  telegram: [CMD.telegram, "הוראות טלגרם", "עזרה טלגרם"],
  telegramBot: [CMD.telegramBot, "טלגרם בוט", "נסיעות בטלגרם", "קבל נסיעות בטלגרם"],
  disconnect: [CMD.disconnect, "ניתוק", "איפוס", "אפס", "נתק הכל"],
  publish: [CMD.publish, "הפצת נסיעה", "הפץ", "פרסום נסיעה"],
  howPublish: [CMD.howPublish, "מדריך הפצה", "איך מפרסמים"],
  publishLists: [CMD.publishLists, "רשימת הפצה", "רשימות"],
  app: [CMD.app, "האפליקציה", "הורד אפליקציה", "הורדת אפליקציה", "להוריד אפליקציה", "הורדת האפליקציה", "app", "אפליקציית נהגים", "אפליקציית הנהגים", "קישור לאפליקציה", "תפסתי בוט", "תפסתי"],
  // "הקבוצות שלי" צריך את הוואטסאפ המחובר, ולכן מטופל ב-handlePublishCommand ולא כמסך
};
const SCREEN_BY_COMMAND = new Map(
  Object.entries(SCREEN_ALIASES).flatMap(([screen, words]) => words.map((w) => [w, screen]))
);
export const screenForCommand = (norm) => SCREEN_BY_COMMAND.get(norm) || null;

// כל הפקודות שהבוט מבין, לעורך הבוט באתר (כיבוי פקודה = הבוט עונה שהאפשרות כבויה, והכפתורים שלה נעלמים)
// protected: אי אפשר לכבות (בלי תפריט הנהג נתקע)
const COMMAND_INFO = {
  menu: ["📋 תפריט", "כללי", "התפריט הראשי, עזרה וסטטוס", true],
  stop: ["🛑 תפוס (עצירת חיפוש)", "חיפוש", "עוצר את כל החיפושים"],
  searches: ["🔎 החיפושים שלי", "חיפוש", "צפייה והסרה של חיפושים"],
  removeSearch: ["🗑️ הסר חיפוש", "חיפוש", "הסרת חיפוש אחד מהרשימה"],
  add: ["➕ הוסף חיפוש", "חיפוש", "הוספת חיפוש לחיפושים הקיימים"],
  replace: ["🔁 החלף חיפוש", "חיפוש", "החלפת החיפושים בחיפוש החדש"],
  cancel: ["✖️ ביטול", "חיפוש", "ביטול חיפוש שממתין לאישור"],
  howSearch: ["✍️ איך מחפשים", "עזרה", "הסבר על כתיבת חיפוש"],
  howClaim: ["✋ איך תופסים", "עזרה", "הסבר על תפיסת נסיעה"],
  guide: ["📖 המדריך", "עזרה", "המדריך המלא"],
  app: ["📲 האפליקציה", "עזרה", "קישור להורדת האפליקציה"],
  connections: ["🔌 החיבורים שלי", "חיבור", "מצב וואטסאפ וטלגרם"],
  connect: ["🔗 חבר אותי", "חיבור", "קוד לחיבור הוואטסאפ"],
  newCode: ["🔄 קוד חדש", "חיבור", "קוד חיבור חדש"],
  connectHelp: ["❓ עזרה בחיבור", "חיבור", "הסבר על החיבור"],
  requestStatus: ["🕓 סטטוס בקשה", "חיבור", "מה מצב בקשת ההצטרפות"],
  disconnect: ["⛔ ניתוק", "חיבור", "מסך הניתוק"],
  disconnectWa: ["⛔ נתק וואטסאפ", "חיבור", "ניתוק הוואטסאפ של הנהג"],
  disconnectTg: ["⛔ נתק טלגרם", "חיבור", "ניתוק הטלגרם של הנהג"],
  telegram: ["✈️ מדריך טלגרם", "טלגרם", "הסבר על חיבור טלגרם"],
  connectTelegram: ["✈️ חבר טלגרם", "טלגרם", "חיבור חשבון טלגרם"],
  telegramBot: ["📨 בוט טלגרם", "טלגרם", "קבלת נסיעות גם בטלגרם"],
  publish: ["📣 הפצת נסיעה", "הפצה", "מסך ההפצה והפצה לפי מספר"],
  howPublish: ["📖 איך מפיצים", "הפצה", "הסבר על הפצת נסיעה"],
  publishLists: ["📋 רשימות הפצה", "הפצה", "רשימות הקבוצות להפצה"],
  allGroups: ["👥 הקבוצות שלי", "הפצה", "כל הקבוצות של הנהג"],
  myJobs: ["🗂️ ההפצות שלי", "הפצה", "ההפצות שהנהג שלח"],
  publishSettings: ["⚙️ הגדרות הפצה", "הפצה", "תשלום ועמלה בהפצה"],
  publishSend: ["🚀 שלח הפצה", "הפצה", "שליחת הפצה לרשימה"],
  publishCancel: ["❌ בטל הפצה", "הפצה", "ביטול הפצה לפני שליחה"],
  publishStop: ["⏹️ עצור הפצה", "הפצה", "עצירת הפצה שרצה"],
  publishResume: ["▶️ המשך הפצה", "הפצה", "המשך הפצה שנעצרה"],
  publishGive: ["🤝 תן נסיעה", "הפצה", "מסירת הנסיעה למבקש"],
  publishShared: ["👥 קבוצות משותפות", "הפצה", "באילו מהקבוצות שלך המבקש נמצא"],
  publishTaken: ["📢 נ לשאר", "הפצה", "הודעת \"נ\" (נתפס) לשאר המבקשים"],
  publishAgain: ["🔁 הפץ שוב", "הפצה", "הפצה חוזרת"],
  publishEdit: ["✏️ ערוך הפצה", "הפצה", "עריכת נסיעה שהופצה"],
  publishDelete: ["🗑️ מחק הפצה", "הפצה", "מחיקת הפצה"],
  publishDone: ["✅ ביצע", "הפצה", "סימון שהנסיעה בוצעה"],
  publishCancelled: ["🚫 לא לקח", "הפצה", "סימון שהמבקש בסוף לא לקח / לא ביצע"],
  publishDismiss: ["🗑️ הסר מבקש", "הפצה", "הסרת בקשה של נהג (לא רוצה לתת לו)"],
  publishRestore: ["↩️ החזר מבקש", "הפצה", "החזרת בקשה שהוסרה"],
  publishThanks: ["🙏 שלח תודה", "הפצה", "הודעת תודה למבצע"],
  publishClose: ["🔒 סגור הפצה", "הפצה", "סגירת הפצה"],
  fees: ["💰 עמלות", "הפצה", "מי שילם עמלה ומי לא"],
  feePaid: ["✅ שולמה עמלה", "הפצה", "סימון שהנהג שילם את העמלה"],
  feeUnpaid: ["↩️ לא שולמה עמלה", "הפצה", "ביטול סימון התשלום"],
  feeRemind: ["🔔 תזכורת עמלה", "הפצה", "תזכורת עדינה למי שלא שילם"],
  feeRemindAll: ["🔔 תזכורת לכולם", "הפצה", "תזכורת לכל מי שלא שילם"],
  feeMonth: ["📊 סיכום עמלות", "הפצה", "כמה הרווחת מהפצות החודש"],
  feeAuto: ["⏰ תזכורת אוטומטית", "הפצה", "תזכורת עמלה לבד אחרי כמה ימים"],
  debtors: ["📒 חובות", "הפצה", "כמה כל נהג חייב לך"],
  debtor: ["👤 חוב של נהג", "הפצה", "כל העמלות של נהג אחד"],
  settleDebt: ["✅ סגור חוב", "הפצה", "סימון שנהג סגר את כל החוב"],
  remindDebt: ["🔔 תזכורת חוב", "הפצה", "תזכורת אחת על כל החוב של נהג"],
  waiveFee: ["🎁 ויתור עמלה", "הפצה", "ויתור על עמלה (לא נספרת)"],
  unwaiveFee: ["↩️ בטל ויתור", "הפצה", "החזרת עמלה שוויתרת עליה"],
};
export const COMMANDS = Object.entries(COMMAND_INFO).map(([key, [title, group, description, locked]]) => ({
  key,
  title,
  group,
  description,
  locked: Boolean(locked),
  words: [...new Set([CMD[key], ...(SCREEN_ALIASES[key] || [])].filter(Boolean))],
}));
registerCommands(COMMANDS);


const row = (id, title, description = "") => ({ id, title, description });
const BTN = {
  menu: { id: CMD.menu, text: "📋 תפריט" },
  stop: { id: CMD.stop, text: "🛑 תפוס" },
  connect: { id: CMD.connect, text: "🔗 חבר וואטסאפ" },
  newCode: { id: CMD.newCode, text: "🔄 קוד חדש" },
  connectHelp: { id: CMD.connectHelp, text: "❓ עזרה בחיבור" },
  connectTelegram: { id: CMD.connectTelegram, text: "✈️ חבר טלגרם" },
  appLink: { text: "📲 הורד את האפליקציה", url: APP_PAGE_URL },
  app: { id: CMD.app, text: "📲 האפליקציה" },
};

// התפריט הראשי - אותו תפריט בדיוק בכל מקום (גם בהתראת נסיעה)
export const MAIN_MENU = {
  label: "📋 תפריט",
  sections: [
    {
      title: "חיפוש",
      rows: [
        row(CMD.stop, "🛑 תפוס", "עצירת כל החיפושים"),
        row(CMD.searches, "🔎 החיפושים שלי", "צפייה והסרה של חיפושים"),
        row(CMD.howSearch, "✍️ איך מחפשים", "דוגמאות קצרות להקלדה"),
      ],
    },
    {
      title: "הפצת נסיעה",
      rows: [
        row(CMD.publish, "📣 הפצת נסיעה", "שולחים נסיעה לקבוצות שלך"),
        row(CMD.myJobs, "🗂️ ההפצות שלי", "מי ביקש, למי נתת, המשך ועצירה"),
        row(CMD.publishLists, "📋 רשימות הפצה", "לאילו קבוצות זה יוצא"),
        row(CMD.fees, "💰 עמלות", "מי שילם, מי לא, וכמה הרווחת החודש"),
      ],
    },
    {
      title: "חשבון ועזרה",
      rows: [
        row(CMD.connections, "🔌 החיבורים שלי", "וואטסאפ, טלגרם ובוט הטלגרם"),
        row(CMD.app, "📲 הורדת האפליקציה", "קישור להורדה, תמיד הגרסה האחרונה"),
        row(CMD.guide, "📖 מדריך", "כל ההסברים במקום אחד"),
      ],
    },
  ],
};

const UNLINKED_MENU = {
  label: "📋 אפשרויות",
  sections: [
    {
      title: "חיבור ועזרה",
      rows: [
        row(CMD.connectHelp, "❓ עזרה בחיבור", "הוראות שלב אחרי שלב"),
        row(CMD.connections, "🔌 החיבורים שלי", "וואטסאפ וטלגרם"),
        row(CMD.app, "📲 הורדת האפליקציה", "קישור להורדה, תמיד הגרסה האחרונה"),
        row(CMD.guide, "📖 מדריך", "כל ההסברים במקום אחד"),
      ],
    },
  ],
};

const canSearch = (linkState) => linkState === "connected" || linkState === "reconnecting";

const LINK_LABEL = {
  connected: "🟢 מחובר",
  reconnecting: "🟡 מקושר, מתחבר מחדש לבד",
  logged_out: "🔴 הוסר מהטלפון",
  unlinked: "⚪ לא מחובר",
};

function searchLines(searches = []) {
  return searches.map((s, i) => `${i + 1}. ${s.displayText}`).join("\n");
}

// מזהה יציב לחיפוש: כפתור "הסר" בהודעה ישנה לא ימחק בטעות חיפוש אחר שקיבל את אותו מספר סידורי
export function searchToken(s) {
  let h = 0;
  for (const ch of `${s.mode}|${s.origin}|${s.destination || ""}${s.mode === "near" && !s.live ? `|${s.lat}|${s.lng}` : ""}`) h = (Math.imul(h, 31) + ch.codePointAt(0)) >>> 0;
  return String(h);
}

// ---------- הצטרפות וחיבור ----------

export function awaitingApprovalCard({ name, needsPhone = false }) {
  let text = `שלום ${name}! 👋\nברוך הבא ל*תפסתי בוט* 🚕\n\n📩 *בקשת ההצטרפות שלך נשלחה למנהל.*\nברגע שתאושר, תקבל כאן כפתור לחיבור.`;
  if (needsPhone) text += `\n\n📱 המספר שלך מוסתר בוואטסאפ. כדי לזרז, שלח אותו כאן (למשל *0521234567*).`;
  return { text, buttons: [{ id: CMD.requestStatus, text: "🕓 מה מצב הבקשה?" }] };
}

export function requestPendingCard() {
  return {
    text: "🕓 *הבקשה שלך עדיין ממתינה לאישור המנהל.*\nכשתאושר, תגיע לכאן הודעה.",
    buttons: [{ id: CMD.requestStatus, text: "🔄 בדוק שוב" }],
  };
}

export function adminJoinRequestCard({ name, phone, hidden = false }) {
  return {
    text:
      `🔔 *בקשת הצטרפות חדשה*\n\n👤 ${name}\n` +
      (hidden ? `📱 המספר מוסתר (מזהה LID: ${phone})` : `📱 ${phone}`),
    buttons: [
      { id: `אשר ${phone}`, text: "✅ אשר" },
      { id: `דחה ${phone}`, text: "❌ דחה" },
    ],
  };
}

export function approvedCard({ name, needsPhone = false }) {
  const head = `🎉 *שלום ${name}, אושרת!*\n\nנשאר צעד אחד: לחבר את הוואטסאפ שלך, כדי שהבוט יסרוק עבורך את קבוצות הנסיעות.`;
  if (needsPhone) {
    return { text: `${head}\n\n📱 שלח את הפקודה עם המספר שלך:\n*חבר אותי 0521234567*`, menu: UNLINKED_MENU };
  }
  return { text: head, buttons: [BTN.connect], menu: UNLINKED_MENU };
}

// עותק בטקסט רגיל, בלי כפתורים, למספר הטלפון עצמו. מגיע גם כשהודעת הכפתורים
// נתקעת אצל הנהג ב"ממתין להודעה" (הצפנה מול המספר המוסתר שהתחלפה)
export function approvedPlainText({ name }) {
  return `🎉 שלום ${name}, אושרת בתפסתי בוט!\n\nכדי להתחיל, שלח כאן: *חבר אותי*\nלתפריט שלח: *תפריט*`;
}

export function needPhoneCard() {
  return {
    text: "📱 *לחיבור נדרש מספר הסלולר שלך.*\n\nשלח כך, עם המספר שלך:\n*חבר אותי 0521234567*",
    buttons: [BTN.connectHelp],
  };
}

export function pairingCodeCard(code, { waitSec = 0, phone = "", replaced = false } = {}) {
  const raw = String(code).replace(/-/g, "");
  const shown = raw.length === 8 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
  let text =
    (replaced ? `♻️ _הקוד הקודם בוטל. רק הקוד הזה עובד._\n\n` : "") +
    `🔑 *קוד החיבור שלך:  ${shown}*\n` +
    (phone ? `📱 למספר *${localPhone(phone)}*. מזינים אותו רק בטלפון של המספר הזה.\n` : "") +
    `\n1. לחץ *📋 העתק קוד* (או לחיצה ארוכה על הקוד בהודעה הבאה)\n` +
    `2. בוואטסאפ: ⋮ או הגדרות ← *מכשירים מקושרים*\n` +
    `3. *קישור מכשיר* ← *קישור באמצעות מספר טלפון*\n` +
    `4. הדבק את הקוד\n\n` +
    `💡 הופיעה התראה מוואטסאפ "הזנת הקוד"? אפשר ללחוץ עליה ולהדביק, אבל רק על ההתראה האחרונה.\n\n` +
    `⏱️ הקוד תקף לכ-5 דקות. עדיף להזין אותו מיד.`;
  if (waitSec) text += `\n_זה עדיין הקוד התקף. קוד חדש אפשר לבקש בעוד ${waitSec} שניות._`;
  return {
    text,
    buttons: [{ text: "📋 העתק קוד", copy: raw }, BTN.newCode, BTN.connectHelp],
  };
}

// אחרי בקשת נסיעה: רק "קיבלתי" / "לא קיבלתי". שאלה נוספת רק כשלא קיבלת
export const OUTCOME = { got: "got:", missed: "miss:", remove: "del:", keep: "keep:" };
export const OUTCOME_WORDS = { got: ["קיבלתי", "קבלתי", "✅ קיבלתי"], missed: ["לא קיבלתי", "לא קבלתי", "❌ לא קיבלתי"], remove: ["מחק מהרשימה"], keep: ["השאר ברשימה"] };

export function claimSentCard(text, alertId) {
  if (!alertId) return { text };
  return {
    text: `${text}\n\nקיבלת את הנסיעה? לחץ כשתדע.`,
    buttons: [
      { id: `${OUTCOME.got}${alertId}`, text: "✅ קיבלתי", say: "קיבלתי" },
      { id: `${OUTCOME.missed}${alertId}`, text: "❌ לא קיבלתי", say: "לא קיבלתי" },
    ],
  };
}

// אותה נסיעה הגיעה גם מהמקור השני (טלגרם / וואטסאפ): הנהג בוחר איפה לבקש
export function secondSourceCard({ text = "", firstId, twinId, firstIsTelegram = false }) {
  const first = { id: `claim:${firstId}`, say: "ת (בציטוט לנסיעה)" };
  const second = { id: `claim:${twinId}`, say: "ת (בציטוט להודעה הזו)" };
  const [whatsapp, telegram] = firstIsTelegram ? [second, first] : [first, second];
  return {
    text: `🟢✈️ *הנסיעה הזו הגיעה גם ב${firstIsTelegram ? "וואטסאפ" : "טלגרם"}*\n${String(text).trim().split("\n")[0]}\n\nאיפה לבקש אותה?`,
    buttons: [
      { ...whatsapp, text: "🟢 ת בוואטסאפ" },
      { ...telegram, text: "✈️ ת בטלגרם" },
    ],
  };
}

// הסדרן כתב "ק" או שלח מספר של לקוח, אחרי שהנהג ביקש את הנסיעה
export function dispatcherApprovedCard({ route = "", dispatcher = "", contact = "", by = "word" } = {}) {
  const local = String(contact || "").replace(/^972/, "0");
  const who = dispatcher ? `הסדרן *${dispatcher}*` : "הסדרן";
  return {
    text: [
      "✅ *קיבלת את הנסיעה!*",
      route ? `🚕 ${route}` : "",
      by === "phone" ? `${who} שלח לך מספר של לקוח.` : `${who} אישר לך.`,
      contact ? `💬 לצ'אט איתו: wa.me/${contact}${local ? ` (${local})` : ""}` : "💬 כנס לצ'אט איתו",
    ].filter(Boolean).join("\n"),
  };
}

export function rideGotCard(fee = null) {
  return withFeeQuestion({ text: "✅ *מעולה, סימנתי שקיבלת.* נסיעה טובה! 🚕" }, fee);
}

// עמלת הסדרן ("תותים") אחרי שקיבלת נסיעה: ברירת המחדל באחוזים, סכום או אחוז אחר, או בלי
export const FEE = { pct: "feep:", other: "feeo:", none: "feen:" };
// מילים להקלדה. רק "תותים": "עמלה 6" / "עמלה 10%" הן הגדרות ההפצה
export const FEE_WORDS = { other: ["תותים אחר", "תותים אחרים"], none: ["בלי תותים", "אין תותים", "בלי עמלה לסדרן"] };

/** fee = feeInfoByAlert מהאפליקציה: { alertId, price, defaultPct, label }. בלי fee הכרטיס לא משתנה */
export function withFeeQuestion(card, fee) {
  if (!fee?.alertId) return card;
  // כבר ענית (למשל כשהסדרן אישר ואחר כך "קיבלתי"): לא שואלים שוב, רק מזכירים מה נקבע
  if (fee.fee) {
    const kept = fee.fee.none ? "⏭️ בלי תותים לנסיעה הזו." : `✂️ תותים: ${fee.label} לסדרן.`;
    return { ...card, text: `${card.text}\n\n${kept}\nלשינוי: *תותים 15%* / *תותים 20* / *בלי תותים*` };
  }
  const pct = fee.defaultPct || 12;
  const cut = fee.price ? Math.round(fee.price * pct) / 100 : 0;
  const lines = [
    card.text,
    "",
    "✂️ *כמה תותים להוריד לסדרן?*",
    fee.price ? `מחיר הנסיעה: ${fee.price} ₪` : "",
    fee.label ? `כרגע: ${fee.label}` : "",
  ];
  return {
    ...card,
    text: lines.filter((l, i) => l || i === 1).join("\n"),
    buttons: [
      { id: `${FEE.pct}${pct}:${fee.alertId}`, text: cut ? `✂️ ${pct}% (${cut} ₪)` : `✂️ ${pct}%`, say: `תותים ${pct}%` },
      { id: `${FEE.other}${fee.alertId}`, text: "✏️ סכום או אחוז אחר", say: "תותים אחר" },
      { id: `${FEE.none}${fee.alertId}`, text: "⏭️ בלי תותים", say: "בלי תותים" },
    ],
  };
}

export function rideFeeOtherCard() {
  return { text: "✏️ *כמה להוריד לסדרן?*\n\nכתוב סכום בשקלים (למשל *20*) או אחוז (למשל *15%*).\nבלי עמלה: *בלי*" };
}

/** fee = המצב אחרי השמירה (feeInfoByAlert) */
export function rideFeeSavedCard(fee = { label: "12%", price: 0, amount: 0 }) {
  const none = fee.fee?.none;
  const lines = [none ? "⏭️ *בלי תותים לנסיעה הזו.*" : `✂️ *נשמר: ${fee.label} לסדרן*`];
  if (!none && fee.price) lines.push(`💵 נשאר לך: ${Math.round((fee.price - fee.amount) * 100) / 100} ₪`);
  else if (!none && fee.fee?.pct) lines.push("האחוז יחושב לפי המחיר שתכתוב ב\"סיימתי\" באפליקציה.");
  lines.push("", "לשינוי: לחץ שוב על הכפתורים, או כתוב *תותים 15%* / *תותים 20* / *בלי תותים*.", "לשנות את ברירת המחדל לכל הנסיעות: *תותים קבוע 10%*", "לכל החודש: *החודש*");
  return { text: lines.join("\n") };
}

export function feeDefaultSetCard(pct = 12) {
  return { text: `✅ *מעכשיו ברירת המחדל: ${pct}%.*\nאחרי כל נסיעה שקיבלת אשאל עם ${pct}%, ואפשר לשנות בכל נסיעה.` };
}

/** stats = summarize (היום / החודש) */
export function monthMoneyCard(stats) {
  const row = (title, b) => {
    if (!b?.count) return `${title}: אין עדיין נסיעות שסיימת`;
    const head = `${title}: ${b.count === 1 ? "נסיעה אחת" : `${b.count} נסיעות`} · 💰 ${b.income} ₪`;
    return b.fee ? `${head}\n   ✂️ עמלות ${b.fee} ₪ · 💵 *נשאר ${b.net} ₪*` : head;
  };
  return {
    text: [
      "📊 *ההכנסות שלך*",
      "━━━━━━━━━━━━━━",
      row("📅 היום", stats?.today),
      row("🗓️ החודש", stats?.month),
      stats?.period ? row(`📌 מ-${stats.period.since.split("-").reverse().join("/")}`, stats.period) : "",
      "━━━━━━━━━━━━━━",
      "נספרות נסיעות שסימנת \"סיימתי\" עם מחיר. עריכה ב\"הנסיעות שלי\" באפליקציה.",
    ].filter(Boolean).join("\n"),
  };
}

export function rideMissedAskCard(alertId) {
  return {
    text: "❌ *סימנתי שלא קיבלת.*\n\nלמחוק את הנסיעה מהרשימה?",
    buttons: [
      { id: `${OUTCOME.remove}${alertId}`, text: "🗑️ כן, מחק", say: "מחק מהרשימה" },
      { id: `${OUTCOME.keep}${alertId}`, text: "📌 השאר ברשימה", say: "השאר ברשימה" },
    ],
  };
}

export function rideRemovedCard() {
  return { text: "🗑️ הנסיעה נמחקה מהרשימה." };
}

export function rideKeptCard() {
  return { text: "📌 הנסיעה נשארת ברשימה, מסומנת \"לא קיבלתי\". קיבלת בכל זאת? כתוב *קיבלתי*." };
}

export function rideOutcomeMissingCard() {
  return { text: "לא מצאתי נסיעה שביקשת לאחרונה. אפשר לסמן ב\"הנסיעות שלי\" באפליקציה." };
}

export function appLoginCodeCard(code) {
  return {
    text:
      `🔐 *כניסה לתפסתי בוט*\n\n` +
      `🔑 הקוד שלך: *${code}*\n\n` +
      `לחץ *📋 העתק קוד* והדבק באפליקציה. הקוד מופיע גם לבד בהודעה הבאה, להעתקה בלחיצה ארוכה.\n` +
      `⏱️ בתוקף ל-5 דקות. לא ביקשת? אל תעביר אותו לאף אחד.`,
    buttons: [{ text: "📋 העתק קוד", copy: code }],
  };
}

export function pairingExpiredCard({ attempts = 1, entered = false } = {}) {
  let text = entered
    ? "⚠️ *הקוד הוזן, אבל וואטסאפ לא השלים את החיבור.*\nזה קורה לפעמים. בקש קוד חדש והזן אותו מיד."
    : "⌛ *קוד החיבור פג.*\nלא נורא, אפשר לקבל קוד חדש בלחיצה.";
  if (entered || attempts >= 2) {
    text +=
      `\n\n*שיהיה קל יותר:*\n` +
      `• הזן את הקוד מיד כשהוא מגיע, ואל תבקש קוד נוסף באמצע\n` +
      `• ודא שהמספר בהודעת הקוד הוא של הטלפון הזה\n` +
      `• במכשירים מקושרים: אם יש כבר 4 מכשירים, הסר ישן\n` +
      `• עדכן את וואטסאפ לגרסה האחרונה`;
  }
  return { text, buttons: [BTN.newCode, BTN.connectHelp] };
}

export function pairingWaitCard(waitSec) {
  return { text: `⏳ אפשר לבקש קוד חדש בעוד ${waitSec} שניות.`, buttons: [BTN.newCode, BTN.connectHelp] };
}

export function pairingFailedCard(reason) {
  return { text: `⚠️ *לא הצלחתי להפיק קוד.*\n${reason}`, buttons: [BTN.newCode, BTN.connectHelp] };
}

export function connectHelpCard({ linkState }) {
  const card = {
    text:
      `❓ *עזרה בחיבור הוואטסאפ*\n\n` +
      `*אנדרואיד:* ⋮ למעלה ← מכשירים מקושרים\n` +
      `*אייפון:* הגדרות ← מכשירים מקושרים\n\n` +
      `משם: *קישור מכשיר* ← *קישור באמצעות מספר טלפון* ← הדבקת הקוד.\n\n` +
      `*לא עובד?*\n` +
      `• הקוד פג: בקש קוד חדש\n` +
      `• הקוד שגוי: רק הקוד האחרון שנשלח תקף\n` +
      `• המספר לא נכון: שלח *חבר אותי 0521234567* עם המספר שלך\n` +
      `• אין מקום למכשיר: הסר מכשיר מקושר ישן ונסה שוב`,
  };
  card.buttons = canSearch(linkState) ? [BTN.menu] : [BTN.newCode, BTN.menu];
  return card;
}

export function alreadyLinkedCard(linkState) {
  return {
    text:
      linkState === "reconnecting"
        ? "🟡 *הוואטסאפ שלך מקושר ומתחבר מחדש לבד.*\nאין צורך בקוד."
        : "✅ *הוואטסאפ שלך כבר מחובר.*\nאין צורך בקוד.",
    menu: MAIN_MENU,
  };
}

export function welcomeCard({ approved = false } = {}) {
  return {
    text:
      `✅ *הוואטסאפ חובר בהצלחה!* 🎉\n` +
      `מעכשיו הבוט סורק עבורך את קבוצות הנסיעות שלך.\n\n` +
      `*איך מתחילים, ב-3 צעדים:*\n` +
      `1️⃣ כתוב כאן מה אתה מחפש, למשל *פנוי שמש פנימי*\n` +
      `2️⃣ כשתגיע נסיעה מתאימה, לוחצים עליה *✋ ת*\n` +
      `3️⃣ כשסיימת לעבוד, כתוב *תפוס* כדי לעצור\n\n` +
      `📲 יש גם אפליקציה, עם התראה והקראה בקול:\n${APP_PAGE_URL}\n\n` +
      playSteps(approved) +
      `כל ההסברים: כתוב *מדריך* או פתח את *📋 תפריט*`,
    buttons: [{ id: CMD.howSearch, text: "✍️ איך מחפשים" }, BTN.appLink],
    menu: MAIN_MENU,
  };
}

export function reconnectedCard() {
  return { text: "✅ *הוואטסאפ חובר מחדש בהצלחה!*", menu: MAIN_MENU };
}

export function loggedOutCard() {
  return {
    text: "⚠️ *הבוט הוסר מהמכשירים המקושרים בטלפון שלך.*\nבלי החיבור הוא לא סורק עבורך נסיעות מוואטסאפ.",
    buttons: [BTN.connect, BTN.connectHelp],
  };
}

// ---------- תפריט, מדריך וחשבון ----------

export function menuCard({ linkState, search }) {
  if (!canSearch(linkState)) {
    return {
      text: `🚕 *תפסתי בוט*\n\n📲 וואטסאפ: ${LINK_LABEL[linkState]}\nכדי לקבל נסיעות מהקבוצות, חבר את הוואטסאפ.`,
      buttons: [BTN.connect],
      menu: UNLINKED_MENU,
    };
  }
  let text = `🚕 *תפסתי בוט*\n\n`;
  if (linkState === "reconnecting") text += `📲 וואטסאפ: ${LINK_LABEL.reconnecting}\n`;
  text += search.active
    ? `🟢 *מחפש עכשיו:*\n${searchLines(search.searches)}`
    : `🔴 *תפוס* (אין חיפוש פעיל)\nלחיפוש, כתוב למשל *פנוי שמש פנימי*`;
  return { text, menu: MAIN_MENU };
}

export function searchesCard({ search }) {
  if (!search.active) {
    return {
      text: "🔎 *אין לך חיפוש פעיל.*\nכתוב מה אתה מחפש, למשל *פנוי שמש פנימי*",
      buttons: [{ id: CMD.howSearch, text: "✍️ איך מחפשים" }, BTN.menu],
    };
  }
  return {
    text: `🔎 *החיפושים הפעילים שלך:*\n${searchLines(search.searches)}`,
    buttons: [BTN.stop, BTN.menu],
    menu: {
      label: "🗑️ הסר חיפוש",
      sections: [
        {
          title: "איזה חיפוש להסיר?",
          rows: search.searches
            .slice(0, 10)
            .map((s, i) => row(`${CMD.removeSearch} ${searchToken(s)}`, `🗑️ חיפוש ${i + 1}`, s.displayText)),
        },
      ],
    },
  };
}

export function howSearchCard() {
  return {
    text:
      `✍️ *מחפשים בהקלדה:*\n\n` +
      `*פנוי שמש*\nבתוך העיר וגם ממנה החוצה\n\n` +
      `*פנוי שמש פנימי*\nרק בתוך העיר\n\n` +
      `*פ שמש ים*\nרק ממקום אחד לשני\n\n` +
      `🎯 *יעד ים*\nכל נסיעה לירושלים, לא משנה מאיפה\n\n` +
      `📍 *סביב חשמונאים 5*\nכל נסיעה שיוצאת עד 5 ק"מ מחשמונאים, לכל יעד\n` +
      `או שלח *מיקום* (📎 ← מיקום) ובחר רדיוס\n\n` +
      `אפשר כך עם כל עיר. חיפוש נוסף? פשוט כתוב אותו.`,
    buttons: [BTN.menu],
  };
}

export function howClaimCard() {
  return {
    text:
      `✋ *תפיסת נסיעה*\n\n` +
      `לחץ *✋ ת* מתחת לנסיעה, או השב עליה בציטוט *ת*.\n` +
      `הבוט יענה בשמך בקבוצה ולסדרן.\n\n` +
      `*בלי הודעה בקבוצה:* בתפריט שמתחת לנסיעה בחר *🔒 ת לפרטי בלבד*, או השב עליה *ת לפרטי*.\n` +
      `כשכתוב בנסיעה *לבקש פה* ואחריו מספר, הבוט שולח רק למספר הזה.\n\n` +
      `לחיצה על הציטוט קופצת להודעה בקבוצה.\n` +
      `קיבלת נסיעה לא קשורה? סמן עליה 👎 וזה יעבור לתיקון.\n\n` +
      `לבדיקת מרחק: השב על הנסיעה *מרחק*.\n\n` +
      `אחרי הבקשה לוחצים *✅ קיבלתי* או *❌ לא קיבלתי*. כשלא קיבלת, הבוט שואל אם למחוק אותה מהרשימה.\n` +
      `✂️ כשקיבלת, הבוט שואל כמה תותים להוריד לסדרן (12% או מה שתקבע, סכום אחר או בלי). זה נספר בהכנסות. *החודש* מראה כמה נשאר לך.\n\n` +
      `⭐ *קבוצה מועדפת:* כשאותה נסיעה מגיעה מכמה קבוצות, היא מגיעה אליך פעם אחת, ו*ת* נשלח בקבוצה המועדפת. מוסיפים ב*הקבוצות שלי* ואז *קבוצה מועדפת 4*, או באפליקציה.\n\n` +
      `🚫 *חסימת סדרן:* בתפריט שמתחת לנסיעה בחר *🚫 חסום את הסדרן*, או כתוב *חסום סדרן 050...*. תחנה: *חסום תחנה* ושם התחנה. הרשימה: *חסומים*, ביטול: *בטל חסימה* ואחריו המספר או השם.`,
    buttons: [BTN.menu],
  };
}

export function guideCard() {
  return {
    text:
      `📖 *המדריך*\n\n` +
      `*הבוט ב-4 צעדים*\n` +
      `1. *מתחברים* פעם אחת עם קוד\n` +
      `2. *כותבים* מה מחפשים: פנוי שמש\n` +
      `3. *לוחצים ת* על נסיעה שרוצים\n` +
      `4. *תפוס* כדי לעצור\n\n` +
      `📣 *הפצה:* יש לך נסיעה לתת? כתוב *הפץ* ואחריו הנסיעה, והבוט ישלח אותה לקבוצות שלך.\n` +
      `✈️ *טלגרם:* סריקת הקבוצות שלך בטלגרם, וקבלת הנסיעות גם בבוט הטלגרם.\n` +
      `⭐ *קבוצה מועדפת:* אותה נסיעה מכמה קבוצות מגיעה פעם אחת, ו*ת* נשלח במועדפת.\n` +
      `📲 *האפליקציה:* התראה והקראה בקול, מרחק וזמן הגעה, הפצה, ופניות למנהל.\n` +
      `💬 *שאלה או תקלה?* באפליקציה: הגדרות > פניות למנהל. התשובה מגיעה גם לכאן.\n\n` +
      `🌙 כל לילה ב-02:00 החיפושים נעצרים. החיבור עצמו נשאר.\n\n` +
      `לכל נושא יש הסבר מלא בתפריט *📖 הסברים*.`,
    buttons: [BTN.appLink, BTN.menu],
    menu: {
      label: "📖 הסברים",
      sections: [
        {
          title: "נסיעות",
          rows: [
            row(CMD.howSearch, "✍️ איך מחפשים", "סוגי החיפוש ודוגמאות"),
            row(CMD.howClaim, "✋ איך תופסים", "ת, ת לפרטי, מרחק, 👎 ומועדפות"),
          ],
        },
        {
          title: "הפצת נסיעה",
          rows: [
            row(CMD.howPublish, "📣 איך מפיצים", "שליחה לקבוצות, מבקשים, תודה ועמלה"),
            row(CMD.publishLists, "📋 רשימות הפצה", "לאילו קבוצות זה יוצא"),
            row(CMD.publishSettings, "⚙️ תשלום ועמלה", "עמלה, ביט/פייבוקס ונוסח ההודעה"),
          ],
        },
        {
          title: "חיבורים ואפליקציה",
          rows: [
            row(CMD.connectHelp, "🔗 חיבור וואטסאפ", "הוראות ופתרון בעיות"),
            row(CMD.telegram, "✈️ מדריך טלגרם", "סריקת קבוצות וקבלה בבוט הטלגרם"),
            row(CMD.telegramBot, "📨 בוט הטלגרם", "קישור אישי לקבלת נסיעות בטלגרם"),
            row(CMD.app, "📲 האפליקציה", "הורדה, כניסה ומה יש בה"),
          ],
        },
      ],
    },
  };
}

// הורדת אפליקציית הנהגים: קישור לדף באתר, שמוריד תמיד את הגרסה האחרונה
export function appCard({ app, approved = false } = {}) {
  return {
    text:
      `📲 *תפסתי בוט · נסיעות לנהגים*${app?.version ? ` · גרסה ${app.version}` : ""}\n\n` +
      `▪️ הנסיעות מהקבוצות שלך עם התראה והקראה בקול\n` +
      `▪️ מרחק וזמן הגעה, וחלון הקבוצה עם ההודעות האחרונות\n` +
      `▪️ הפצת נסיעות לקבוצות, רשימות הפצה ותודה ועמלה\n` +
      `▪️ פניות למנהל, והגדרות סינון וקבוצות\n\n` +
      playSteps(approved) +
      `⬇️ *להורדה${playSteps(approved) ? " מהאתר" : ""}:*\n${APP_PAGE_URL}\n\n` +
      `*איך נכנסים:* פותחים את האפליקציה, כותבים את מספר הטלפון, והבוט שולח לכאן קוד כניסה.\n` +
      `*כבר מותקנת?* מתקינים מעליה, שום דבר לא נמחק. כשיוצאת גרסה חדשה, האפליקציה מציעה לעדכן.\n` +
      `_אנדרואיד בלבד. אם הטלפון שואל, מאשרים התקנה מהדפדפן._`,
    buttons: [BTN.appLink, BTN.menu],
  };
}

export function connectionsCard({ linkState, telegram, botLink }) {
  const linked = canSearch(linkState);
  const tg = Boolean(telegram?.connected || telegram?.hasSavedSession);
  const rows = [];
  if (!linked) rows.push(row(CMD.connect, "🔗 חבר וואטסאפ", "קבלת קוד חיבור"));
  if (!tg) rows.push(row(CMD.connectTelegram, "✈️ חבר טלגרם", "סריקת הקבוצות והערוצים שלך"));
  if (botLink?.enabled) rows.push(row(CMD.telegramBot, "📨 נסיעות בטלגרם", "קבלה בפרטי מהבוט"));
  rows.push(row(CMD.telegram, "📖 מדריך טלגרם"));
  if (linked || tg) rows.push(row(CMD.disconnect, "⛔ ניתוק חשבון", "עם שאלה לפני הניתוק"));

  let text = `🔌 *החיבורים שלי*\n\n📲 וואטסאפ: ${LINK_LABEL[linkState]}\n`;
  text += `✈️ טלגרם: ${tg ? "🟢 מחובר" : "⚪ לא מחובר"}${tg && telegram.username ? ` (${telegram.username})` : ""}`;
  if (botLink?.enabled) text += `\n📨 נסיעות בטלגרם: ${botLink.linked ? "🟢 פעיל" : "⚪ לא פעיל"}`;
  return {
    text,
    buttons: [BTN.menu],
    menu: { label: "⚙️ ניהול חיבורים", sections: [{ title: "חיבורים", rows }] },
  };
}

// מדריך טלגרם מסודר: שני חיבורים נפרדים, שלב אחרי שלב, עם המצב של הנהג
export function telegramCard({ telegram, botLink }) {
  const tg = Boolean(telegram?.connected || telegram?.hasSavedSession);
  const receiving = Boolean(botLink?.enabled && botLink.linked);
  let text = `✈️ *מדריך טלגרם*\n\nיש שני חיבורים נפרדים. אפשר אחד מהם או את שניהם.\n\n`;

  if (botLink?.enabled) {
    text +=
      `*1️⃣ לקבל את הנסיעות גם בטלגרם* ${receiving ? "🟢 פעיל" : "⚪ לא פעיל"}\n` +
      `▪️ לחץ על הכפתור *📨 פתח את הבוט בטלגרם* שבהמשך.\n` +
      `▪️ טלגרם ייפתח בצ'אט עם הבוט @${botLink.username}. לחץ *Start* (התחל) בתחתית המסך.\n` +
      `▪️ לא רואים Start? שלח לבוט את ההודעה שכבר כתובה בתיבת הכתיבה, כמו שהיא.\n` +
      `▪️ הבוט יענה שאתה מחובר, ומעכשיו הנסיעות יגיעו גם לשם.\n` +
      `▪️ להפסקה: שלח לבוט */stop*.\n` +
      `⚠️ הקישור אישי שלך. אל תעביר אותו לאחרים.\n\n`;
  }

  text +=
    `*${botLink?.enabled ? "2️⃣" : "1️⃣"} לסרוק את הקבוצות והערוצים שלך בטלגרם* ${tg ? "🟢 מחובר" : "⚪ לא מחובר"}\n` +
    `כך נסיעות מהקבוצות שלך בטלגרם מגיעות אליך כמו מוואטסאפ.\n` +
    `▪️ שלח כאן *חבר טלגרם*.\n` +
    `▪️ טלגרם ישלח קוד בהודעה מ-*Telegram* באפליקציית טלגרם שלך.\n` +
    `▪️ שלח כאן את הקוד (5 ספרות).\n` +
    `▪️ יש לך סיסמה דו-שלבית? שלח *סיסמת טלגרם* ואחריה את הסיסמה.\n` +
    `▪️ אפשר גם באפליקציה (תפסתי בוט): הגדרות > טלגרם, וגם במספר טלגרם אחר מהוואטסאפ.\n\n` +
    `נסיעה מטלגרם מסומנת ✈️ ותופסים אותה באותו כפתור ת.`;

  const buttons = [];
  if (botLink?.enabled && !receiving) buttons.push({ text: "📨 פתח את הבוט בטלגרם", url: botLink.link });
  if (!tg) buttons.push(BTN.connectTelegram);
  buttons.push(BTN.menu);
  return { text, buttons };
}

export function telegramBotCard({ botLink }) {
  if (!botLink?.enabled) {
    return { text: "ℹ️ בוט הטלגרם לא פעיל כרגע. הנסיעות ממשיכות להגיע לכאן.", buttons: [BTN.menu] };
  }
  if (botLink.linked) {
    return {
      text: `✅ אתה מקבל נסיעות גם בטלגרם (@${botLink.username}).\nלהפסקה: שלח /stop לבוט בטלגרם.`,
      buttons: [BTN.menu],
    };
  }
  return {
    text:
      "📨 *נסיעות גם בטלגרם*\n\n" +
      "▪️ לחץ על *✈️ פתח את הבוט*.\n" +
      "▪️ בטלגרם לחץ *Start* (התחל). לא רואים? שלח את ההודעה שכבר כתובה בתיבת הכתיבה.\n" +
      "▪️ הבוט יאשר שאתה מחובר.\n\n" +
      "⚠️ הקישור אישי שלך. אל תעביר אותו לאחרים.",
    buttons: [{ text: "✈️ פתח את הבוט", url: botLink.link }, { id: CMD.telegram, text: "📖 מדריך טלגרם" }, BTN.menu],
  };
}

export function telegramCodeSentCard() {
  return {
    text: "📩 *הקוד נשלח לאפליקציית טלגרם שלך.*\n\nשלח כאן את 5 הספרות שקיבלת.",
    buttons: [{ id: CMD.connectTelegram, text: "🔄 קוד חדש" }, { id: CMD.telegram, text: "❓ עזרה" }],
  };
}

export function telegramConnectedCard(username, botLink = null) {
  let text = `🎉 *הטלגרם חובר בהצלחה!*${username ? ` (${username})` : ""}\nמעכשיו נסיעות מהקבוצות שלך בטלגרם יגיעו לכאן עם ✈️.`;
  if (botLink?.enabled && !botLink.linked && botLink.link) {
    text +=
      `\n\n📨 *רוצה לקבל את הנסיעות גם בטלגרם?*\n` +
      `▪️ לחץ *📨 פתח את בוט הטלגרם* (או על הקישור):\n${botLink.link}\n` +
      `▪️ בטלגרם לחץ *Start* (התחל). לא רואים? שלח את ההודעה שכבר כתובה בתיבת הכתיבה.\n` +
      `⚠️ הקישור אישי שלך. אל תעביר אותו לאחרים.`;
    return { text, buttons: [{ text: "📨 פתח את בוט הטלגרם", url: botLink.link }, BTN.menu] };
  }
  if (botLink?.enabled && botLink.linked) {
    text += `\n📨 בוט הטלגרם (@${botLink.username}) כבר פעיל אצלך.`;
    return { text, buttons: [BTN.menu] };
  }
  return { text, buttons: [{ id: CMD.telegramBot, text: "📨 קבל גם בטלגרם" }, BTN.menu] };
}

export function telegramErrorCard(message) {
  return { text: `⚠️ *טלגרם:* ${message}`, buttons: [{ id: CMD.connectTelegram, text: "🔄 נסה שוב" }, BTN.menu] };
}

export function disconnectCard({ linkState, telegram }) {
  const buttons = [{ id: CMD.menu, text: "↩️ חזור בלי לנתק" }];
  if (canSearch(linkState)) buttons.push({ id: CMD.disconnectWa, text: "⛔ נתק וואטסאפ" });
  if (telegram?.connected || telegram?.hasSavedSession) buttons.push({ id: CMD.disconnectTg, text: "⛔ נתק טלגרם" });
  return { text: "⚠️ *ניתוק חשבון*\nאחרי ניתוק יש להתחבר מחדש עם קוד. מה לנתק?", buttons };
}

export function disconnectedWaCard() {
  return { text: "✅ *הוואטסאפ נותק לבקשתך.*", buttons: [BTN.connect, BTN.menu] };
}

export function disconnectedTgCard() {
  return { text: "✅ *הטלגרם נותק לבקשתך.*", buttons: [BTN.connectTelegram, BTN.menu] };
}

// ---------- חיפושים ----------

export function searchStartedCard({ search }) {
  return { text: `✅ *מחפש לך:*\n${searchLines(search.searches)}`, buttons: [BTN.stop], menu: MAIN_MENU };
}

// הנהג שלח סיכת מיקום: חיפוש סביבו בלחיצה (המיקום משמש גם ל"מרחק")
export function nearPinCard({ place }) {
  const where = place ? ` (ליד *${place}*)` : "";
  return {
    text: `📍 *המיקום נקלט*${where}.\n\nלחפש נסיעות שיוצאות מסביבך, לכל יעד?\nבחר רדיוס, או כתוב למשל *סביבי 8*.`,
    buttons: [
      { id: "סביבי 3", text: "📍 3 ק\"מ" },
      { id: "סביבי 5", text: "📍 5 ק\"מ" },
      { id: "סביבי 10", text: "📍 10 ק\"מ" },
    ],
  };
}

export function nearNeedsLocationCard() {
  return {
    text: `📍 *לא ידוע איפה אתה.*\n\nשלח מיקום (📎 ← מיקום ← המיקום הנוכחי), או כתוב שם של מקום:\n*סביב חשמונאים 5*`,
    buttons: [BTN.menu],
  };
}

// חיפוש שזז עם הנהג, בלי מיקום עדכני מהטלפון
export function liveLocationLostCard() {
  return {
    text: "📍 *המיקום שלך הפסיק להתעדכן*, ולכן החיפוש שזז איתך לא מביא כרגע נסיעות.\n\nפתח את האפליקציה לרגע, ובדוק שהמיקום בטלפון דלוק ושיש אינטרנט. החיפוש ימשיך לבד.",
    buttons: [BTN.menu],
  };
}

// "פנוי תפרח", "פנוי": אין עיר שאפשר לחפש. near = המקום מוכר על המפה, אז מציעים חיפוש סביבו
export function unknownPlaceCard({ place = "", near = false } = {}) {
  return {
    text: place
      ? `🤔 *לא מכיר את "${place}" כעיר לחיפוש, אז לא התחלתי לחפש.*${near ? `\n\nאפשר לחפש כל נסיעה שיוצאת מהאזור:` : "\n\nכתוב שם של עיר, למשל: *פנוי שמש*"}`
      : "🤔 *מאיפה לחפש?*\n\nכתוב גם עיר, למשל: *פנוי שמש* או *פנוי שמש פנימי*",
    buttons: near ? [{ id: `סביב ${place} 5`, text: `📍 5 ק"מ סביב ${place}`.slice(0, 24) }, BTN.menu] : [BTN.menu],
  };
}

export function searchStoppedCard() {
  return { text: "🛑 *עצרתי את החיפוש.*\nלחיפוש חדש, פשוט כתוב אותו.", menu: MAIN_MENU };
}

export function confirmStopCard({ search }) {
  return {
    text: `🤔 *לא עצרתי. התכוונת לעצור את החיפוש?*\n🟢 עדיין מחפש: ${search.displayText}`,
    buttons: [{ id: CMD.stop, text: "🛑 כן, תפוס" }, { id: CMD.menu, text: "↩️ לא, תמשיך" }],
  };
}

export function searchExistsCard({ search }) {
  return { text: `ℹ️ *החיפוש הזה כבר פעיל:*\n${searchLines(search.searches)}`, buttons: [BTN.stop], menu: MAIN_MENU };
}

export function pendingSearchCard({ search, pending }) {
  return {
    text: `❓ *כבר יש לך חיפוש פעיל:*\n${searchLines(search.searches)}\n\n*החדש:* ${pending.displayText}\nלהוסיף או להחליף?`,
    buttons: [
      { id: CMD.add, text: "➕ הוסף" },
      { id: CMD.replace, text: "🔁 החלף" },
      { id: CMD.cancel, text: "✖️ ביטול" },
    ],
  };
}

export function searchUpdatedCard({ title, search }) {
  const text = search.active
    ? `${title}\n\n🔎 *פעיל עכשיו:*\n${searchLines(search.searches)}`
    : `${title}\n\n🔴 אין חיפוש פעיל.`;
  return { text, buttons: search.active ? [BTN.stop] : [], menu: MAIN_MENU };
}

export function nothingPendingCard() {
  return { text: "ℹ️ אין בקשה שממתינה לתשובה (אולי כבר טופלה).", menu: MAIN_MENU };
}

export function nightlyStopCard(displayText) {
  return {
    text: `🌙 *ניתוק לילי של החיפוש*\n${displayText || ""}\n\nהחיפוש נעצר ב-02:00 (החיבור עצמו נשאר).\nלחזרה, כתוב חיפוש חדש.`,
    menu: MAIN_MENU,
  };
}

export function notUnderstoodCard({ search }) {
  return {
    text:
      `🤔 *לא הבנתי.*\n` +
      (search.active ? `🟢 מחפש: ${search.displayText}` : "לחיפוש, כתוב למשל *פנוי שמש פנימי*"),
    buttons: [{ id: CMD.howSearch, text: "✍️ איך מחפשים" }],
    menu: MAIN_MENU,
  };
}

// שינוי חיפוש שבוצע באתר
export function siteSearchCard({ before, after, linkState }) {
  let text;
  if (after.active) {
    text = `🌐 *הופעל לך חיפוש מהאתר*\n\n🔎 *מחפש עכשיו:*\n${searchLines(after.searches)}`;
    if (before.active) text += `\n\n🔁 *במקום:*\n${searchLines(before.searches)}`;
    if (!canSearch(linkState)) text += `\n\n⚠️ הוואטסאפ שלך לא מחובר, ולכן הקבוצות שלך בוואטסאפ לא נסרקות.`;
  } else {
    text = `🌐 *החיפוש שלך נעצר מהאתר*\n\n🛑 *נעצר:*\n${searchLines(before.searches)}`;
  }
  const buttons = after.active ? [BTN.stop] : [];
  if (!canSearch(linkState)) return { text, buttons: [...buttons, BTN.connect], menu: UNLINKED_MENU };
  return { text, buttons, menu: MAIN_MENU };
}

// ---------- הפצת נסיעה (ride-publisher.js) ----------

const LIST_LETTERS = "אבגדהוזחטי";
const LIST_LABELS = [...LIST_LETTERS].map((l, i) => (i === 0 ? "הפצה" : `הפצה ${l}`));
// הרשימות שבשימוש, ועוד אחת ריקה להוספה (עד 10)
const shownLists = (lists = []) => {
  const used = lists.filter((l) => l.used);
  const empty = lists.find((l) => !l.used);
  return empty ? [...used, empty] : used;
};
// מה מקלידים לרשימה הזו: "הוסף להפצה" / "הוסף להפצה ב"
const listCommandSuffix = (no) => (no > 1 ? ` ${LIST_LETTERS[no - 1]}` : "");
const localPhone = (p) => {
  const d = String(p || "").replace(/\D/g, "");
  const local = d.startsWith("972") ? `0${d.slice(3)}` : d;
  return /^0\d{9}$/.test(local) ? `${local.slice(0, 3)}-${local.slice(3, 6)}-${local.slice(6)}` : local;
};
const listLine = (l) => `• *${l.name}*: ${l.groups.length ? `${l.groups.length} קבוצות` : "ריקה"}`;

export function howPublishCard() {
  return {
    text:
      `📣 *הפצת נסיעה*\n\n` +
      `*1. בוחרים קבוצות.* אפשר עד 10 רשימות: *הפצה*, *הפצה ב*, *הפצה ג* ועד *הפצה י*. אפשר לתת להן שם משלך: *שם להפצה ירושלים*.\n` +
      `הכי פשוט: בוואטסאפ, במסננים שמעל הצ'אטים, לוחצים ➕ > רשימה חדשה, קוראים לה *הפצה* ומוסיפים קבוצות. תוך דקה הבוט מתעדכן ושולח אישור.\n` +
      `אפשר גם באפליקציה, או כאן: *הקבוצות שלי* ואז *הוסף להפצה 3 7*.\n\n` +
      `*2. מפיצים.* כותבים *הפץ* ואחריו הנסיעה, ובוחרים רשימה.\n` +
      `שורה *לקוח: 05...* לא תפורסם. היא נשמרת רק לך, ונשלחת למי שתיתן לו את הנסיעה.\n\n` +
      `*3. מחכים.* הבוט שולח מהוואטסאפ שלך, קבוצה כל 8–15 שניות.\n` +
      `כשמישהו עונה על הנסיעה *בציטוט* (בקבוצה, או "השב בפרטי"), השליחה לשאר הקבוצות נעצרת ותקבל כאן את השם, הטלפון, הקבוצה ומה כתב. תשובה בלי ציטוט לא נחשבת, חוץ מ"ת 4", "ת5" או "ת פה" ממש מיד אחרי ההודעה שלך: עד דקה, ובלי אף הודעה באמצע (בקבוצה או בפרטי). היא מגיעה אליך מסומנת "בלי ציטוט", ולא עוצרת. מי שכתב גם בקבוצה וגם בפרטי מגיע אליך פעם אחת.\n\n` +
      `*4. נותנים.* *🤝 תן לו* שולח לו בפרטי את הנסיעה ואת מספר הלקוח. אחר כך מסמנים *✅ ביצע* או *❌ לא לקח*. לא לקח? נותנים לאחר, או *▶️ המשך* לקבוצות שעוד לא קיבלו.\n\n` +
      `*5. תודה ועמלה.* אחרי *ביצע*: *💰 שלח תודה ועמלה* שולח לו הודעה מסודרת עם הסכום ואיך לשלם. עמלה קבועה או באחוזים (למשל 10% מנסיעה של 50 ₪ = 5 ₪, מחושב לבד). קובעים ב*תשלום ועמלה*. רוצה לכתוב את כל ההודעה בעצמך? *נוסח הודעה*.\n\n` +
      `*הכול ב🗂️ ההפצות שלי:* עצירה, המשך, *הפץ שוב*, עריכה (*ערוך הפצה* ואז הנוסח החדש; חל מעכשיו, ההודעות שכבר יצאו לא משתנות) ו*מחק מהרשימה*. אפשר כמה הפצות: חדשה מחכה בתור ויוצאת כשהקודמת מסתיימת.\n\n` +
      `*סדר ומהירות:* *סדר הפצה* מראה מי מקבלת ראשונה. *העבר בהפצה 5 ל 1* מזיז, *העבר 5 מהפצה להפצה ב* מעביר רשימה. כל שינוי נשמר ב*שינויים בהפצה*, ואפשר *החזר שינוי 1*. *מהירות הפצה* רגיל / מהיר / טורבו.\n` +
      `*חסום קבוצה 4* = לא לקבל ממנה נסיעות (הפרסום אליה ממשיך). *מועדף 050...* = נסיעות מהסדרן יגיעו מסומנות ⭐.\n\n` +
      `🛡️ כדי שוואטסאפ לא יחסום את המספר שלך: עד 50 קבוצות ברשימה ועד 6 הפצות בשעה.`,
    buttons: [{ id: CMD.myJobs, text: "🗂️ ההפצות שלי" }, { id: CMD.publishSettings, text: "⚙️ תשלום ועמלה" }, BTN.menu],
  };
}

export function publishHomeCard({ linkState, publish }) {
  if (!canSearch(linkState)) {
    return {
      text: `📣 *הפצת נסיעה*\n\nהבוט מפיץ את הנסיעה מהוואטסאפ שלך, ולכן צריך קודם לחבר אותו.`,
      buttons: [BTN.connect, { id: CMD.howPublish, text: "📖 איך מפיצים" }],
      menu: UNLINKED_MENU,
    };
  }
  const lists = publish?.lists || [];
  return {
    text:
      `📣 *הפצת נסיעה*\n\n` +
      `כתוב *הפץ* ואחריו הנסיעה, למשל:\n*הפץ שמש ים 180 עכשיו*\n\n` +
      `📋 *הרשימות שלך:*\n${shownLists(lists).map(listLine).join("\n")}`,
    buttons: [{ id: CMD.publishLists, text: "📋 רשימות הפצה" }, { id: CMD.howPublish, text: "📖 איך מפיצים" }, BTN.menu],
  };
}

export function publishPreviewCard({ text, customerPhone, lists }) {
  const ready = lists.filter((l) => l.groups.length);
  let body = `📣 *לשלוח את הנסיעה?*\n\n${text}`;
  if (customerPhone) body += `\n\n📞 לקוח (לא יפורסם): ${localPhone(customerPhone)}`;
  if (!ready.length) {
    return {
      text: `${body}\n\n⚠️ *כל רשימות ההפצה ריקות.* קודם הוסף קבוצות.`,
      buttons: [{ id: CMD.publishLists, text: "📋 רשימות הפצה" }, { id: CMD.howPublish, text: "📖 איך מפיצים" }],
    };
  }
  const send = (l) => ({ id: `${CMD.publishSend} ${l.no}`, text: `🚀 ${l.name} (${l.groups.length})` });
  // עד 2 רשימות: כפתורים. יותר: תפריט לבחירה
  if (ready.length <= 2) return { text: `${body}\n\nלאיזו רשימה?`, buttons: [...ready.map(send), { id: CMD.publishCancel, text: "❌ ביטול" }] };
  return {
    text: `${body}\n\nלאיזו רשימה? בחר בתפריט.`,
    buttons: [{ id: CMD.publishCancel, text: "❌ ביטול" }],
    menu: {
      label: "🚀 בחר רשימה",
      sections: [{ title: "לאן להפיץ?", rows: ready.slice(0, 10).map((l) => row(`${CMD.publishSend} ${l.no}`, `🚀 ${l.name}`.slice(0, 24), `${l.groups.length} קבוצות`)) }],
    },
  };
}

export function publishCancelledCard() {
  return { text: "👌 בוטל. לא נשלח כלום.", buttons: [BTN.menu] };
}

export function publishStartedCard({ job }) {
  if (job.state === "queued") {
    return {
      text: `⏳ *ההפצה בתור* · ${job.groups.length} קבוצות ברשימה *${job.listName || LIST_LABELS[job.list - 1]}*\n\nהיא תצא מיד כשההפצה הקודמת תסתיים.`,
      buttons: [{ id: `${CMD.publishStop} ${job.id}`, text: "⏹️ בטל" }, { id: CMD.myJobs, text: "🗂️ ההפצות שלי" }],
    };
  }
  const minutes = Math.max(1, Math.round(((job.pending || job.groups.length) - 1) * 11.5 / 60));
  return {
    text:
      `🚀 *ההפצה יצאה* · ${job.pending || job.groups.length} קבוצות ברשימה *${job.listName || LIST_LABELS[job.list - 1]}*\n\n` +
      `קבוצה כל 8–15 שניות, בערך ${minutes} דק'.\nכשמישהו יענה על הנסיעה בציטוט (בקבוצה או בפרטי), אעצור ואשלח לך אותו כאן.`,
    buttons: [{ id: `${CMD.publishStop} ${job.id}`, text: "⏹️ עצור" }, { id: `${CMD.publishJob} ${job.id}`, text: "📋 ההפצה" }],
  };
}

const STATUS_MARK = { given: "🤝 קיבל ממך", done: "✅ ביצע", cancelled: "❌ בסוף לא" };
const SIGNAL_MARK = { calling: "📞 מתקשר ללקוח", agreed: "🤝 סגר עם הלקוח" };
const requesterLine = (r) =>
  `${r.n}. *${r.name}*${r.phone ? ` ${localPhone(r.phone)}` : ""}` +
  `${r.private ? " · בפרטי" : r.group ? ` · ${r.group}` : ""}${r.status ? ` · ${STATUS_MARK[r.status]}` : ""}${r.thanked ? (r.paidFee ? (r.feePaid ? " · 💰 שילם" : " · 💰 לא שילם עדיין") : " · 💰") : ""}${r.status === "given" && r.signal ? ` · ${SIGNAL_MARK[r.signal] || ""}` : ""}${r.takenSent ? " · קיבל נ" : ""}${r.dismissed ? " · 🗑️ הוסר" : ""}`;

export function publishRequestCard({ job, requester }) {
  const title = requester.private ? "🙋 *מבקש בפרטי*" : "🙋 *מבקש לנסיעה שלך*";
  let text = `${title}\n\n👤 ${requester.name}\n`;
  if (requester.phone) text += `📞 ${localPhone(requester.phone)}\n`;
  if (requester.group) text += `👥 ${requester.group}${requester.private ? " (השיב לך בפרטי)" : ""}\n`;
  if (requester.text) text += `💬 "${requester.text}"\n`;
  if (!requester.quoted) text += requester.private
    ? `\nℹ️ כתב לך בפרטי בלי ציטוט. ודא שזה על הנסיעה הזו.`
    : `\nℹ️ כתב בקבוצה בלי ציטוט, מיד אחרי ההפצה שלך. ודא שזה על הנסיעה הזו.`;
  text += `\n🚕 ${firstLine(job.text)}`;
  if (requester.n === 1 && job.stopReason === "request") text += `\n\n⏸️ עצרתי את השליחה לשאר הקבוצות.`;
  const buttons = [];
  if (!job.doneBy) buttons.push({ id: `${CMD.publishGive} ${job.id} ${requester.n}`, text: job.givenTo ? "🤝 תן לו במקום" : "🤝 תן לו" });
  // עד 3 כפתורים. "📋 ההפצה" נמצא בכרטיס הקבוצות המשותפות
  buttons.push({ id: `${CMD.publishShared} ${job.id} ${requester.n}`, text: "👥 קבוצות משותפות" });
  if (!requester.phone) buttons.push({ id: `${CMD.publishJob} ${job.id}`, text: "📋 ההפצה" });
  if (requester.phone) buttons.push({ text: "💬 צ'אט איתו", url: `https://wa.me/${requester.phone}` });
  return { text, buttons };
}

// "קבוצות משותפות": באילו מהקבוצות שלך המבקש נמצא. קודם אלה שהנסיעה נשלחה אליהן
export function publishSharedGroupsCard({ job, requester, groups }) {
  let text = `👥 *הקבוצות המשותפות שלך עם ${requester.name}*\n`;
  if (requester.phone) text += `📞 ${localPhone(requester.phone)}\n`;
  if (requester.group) text += `🙋 ביקש מ: ${requester.group}${requester.private ? " (בפרטי)" : ""}\n`;
  if (!groups.length) {
    text += `\nלא מצאתי אותו באף קבוצה שלך.` + (requester.phone ? "" : ` (המספר שלו מוסתר, אז ייתכן שפספסתי.)`);
  } else {
    const sent = groups.filter((g) => g.sent);
    const rest = groups.filter((g) => !g.sent);
    if (sent.length) text += `\n🚕 *קיבלו את הנסיעה הזו (${sent.length}):*\n${sent.map((g) => `• ${g.name}`).join("\n")}\n`;
    if (rest.length) text += `\n${sent.length ? "*עוד קבוצות משותפות" : "*קבוצות משותפות"} (${rest.length}):*\n${rest.slice(0, 40).map((g) => `• ${g.name}`).join("\n")}` +
      (rest.length > 40 ? `\nועוד ${rest.length - 40}...` : "");
  }
  const buttons = [];
  if (!job.doneBy) buttons.push({ id: `${CMD.publishGive} ${job.id} ${requester.n}`, text: job.givenTo ? "🤝 תן לו במקום" : "🤝 תן לו" });
  buttons.push({ id: `${CMD.publishJob} ${job.id}`, text: "📋 ההפצה" });
  if (requester.phone) buttons.push({ text: "💬 צ'אט איתו", url: `https://wa.me/${requester.phone}` });
  return { text: text.trim(), buttons };
}

const firstLine = (text) => String(text || "").split("\n").map((l) => l.trim()).filter(Boolean)[0] || "";

export function publishGivenCard({ job }) {
  const r = job.requesters[job.givenTo - 1];
  return {
    text:
      `🤝 *שלחתי ל${r?.name || "נהג"} בפרטי* את הנסיעה${job.customerPhone ? " ואת מספר הלקוח" : ""}.\n\n` +
      `עדכן אותי מה קרה: הוא *ביצע*, או *לא לקח* (ואז אפשר לתת לאחר או להמשיך להפיץ).`,
    buttons: [
      { id: `${CMD.publishDone} ${job.id} ${job.givenTo}`, text: "✅ ביצע" },
      { id: `${CMD.publishCancelled} ${job.id} ${job.givenTo}`, text: "❌ לא לקח" },
      // עד 3 כפתורים: כשיש למי לשלוח "נ", "📋 ההפצה" מופיע בכרטיס שאחרי השליחה
      job.takenPending
        ? { id: `${CMD.publishTaken} ${job.id}`, text: `📢 נ לשאר (${job.takenPending})` }
        : { id: `${CMD.publishJob} ${job.id}`, text: "📋 ההפצה" },
    ],
  };
}

// המבקש שקיבל ממך כתב "מ" (מתקשר ללקוח) או "ס" (סגר עם הלקוח). "ביצע" נשאר באישור שלך
export function publishSignalCard({ job, requester, signal }) {
  const agreed = signal === "agreed";
  const text =
    (agreed ? `🤝 *${requester.name} כתב "ס"*: סגר עם הלקוח ולוקח את הנסיעה.` : `📞 *${requester.name} כתב "מ"*: מתקשר עכשיו ללקוח.`) +
    `\n\n🚕 ${firstLine(job.text)}` +
    (agreed ? `\n\nכשזה נכון, סמן *ביצע*. לא סימנתי לבד.` : "");
  const buttons = [];
  if (agreed) buttons.push({ id: `${CMD.publishDone} ${job.id} ${requester.n}`, text: "✅ ביצע" });
  buttons.push({ id: `${CMD.publishCancelled} ${job.id} ${requester.n}`, text: "❌ בסוף לא" });
  buttons.push({ id: `${CMD.publishJob} ${job.id}`, text: "📋 ההפצה" });
  return { text, buttons };
}

// אחרי "נ לשאר"
export function publishTakenCard({ job, sent, failed }) {
  let text = sent
    ? `📢 *שלחתי "נ" ל-${sent} מבקשים* שלא קיבלו את הנסיעה. עכשיו הם יודעים שהיא נתפסה.`
    : `אין למי לשלוח "נ": כל המבקשים כבר עודכנו.`;
  if (failed) text += `\n⚠️ ל-${failed} לא הצלחתי לשלוח. נסה שוב: *${CMD.publishTaken} ${job.id}*`;
  return { text, buttons: [{ id: `${CMD.publishJob} ${job.id}`, text: "📋 ההפצה" }] };
}

export function publishOutcomeCard({ job, n }) {
  const r = job.requesters[n - 1];
  if (r?.status === "done") {
    return {
      text:
        `✅ *${r.name} ביצע את הנסיעה.*\n\n` +
        (job.fee === null
          ? `העמלה שלך באחוזים, ובנסיעה אין מחיר. שלח *מחיר הפצה ${job.id}* ואחריו המחיר, ואז שלח תודה. או סכום משלך: *שלח תודה ${job.id} ${n} עמלה 15*.`
          : job.fee
            ? `לשלוח לו הודעת תודה עם עמלה של ${job.fee} ₪? סכום אחר: *שלח תודה ${job.id} ${n} עמלה 15*.`
            : `לשלוח לו הודעת תודה? אפשר לקבוע עמלה ואמצעי תשלום ב*תשלום ועמלה*.`),
      buttons: [
        { id: `${CMD.publishThanks} ${job.id} ${n}`, text: "💰 שלח תודה ועמלה" },
        { id: `${CMD.publishClose} ${job.id}`, text: "🔒 סגור בלי תשלום" },
        { id: CMD.publishSettings, text: "⚙️ תשלום ועמלה" },
      ],
    };
  }
  const buttons = [{ id: `${CMD.publishJob} ${job.id}`, text: "🤝 לתת לאחר" }];
  if (job.pending) buttons.unshift({ id: `${CMD.publishResume} ${job.id}`, text: `▶️ המשך להפיץ (${job.pending})` });
  else buttons.unshift({ id: `${CMD.publishAgain} ${job.id}`, text: "🔁 הפץ שוב" });
  return { text: `❌ *סימנתי: ${r?.name || "הוא"} בסוף לא.*\nהנסיעה פנויה שוב.`, buttons };
}

export function publishThanksSentCard({ job, n, text }) {
  const r = job.requesters[n - 1];
  const tracked = r?.paidFee ? `\n\n📒 העמלה נרשמה ב*עמלות*. כשישלם: *${CMD.feePaid} ${job.id} ${n}*` : "";
  return { text: `💰 *נשלח ל${r?.name || "נהג"}:*\n\n${text}${tracked}`, buttons: [{ id: CMD.fees, text: "💰 עמלות" }, { id: CMD.myJobs, text: "🗂️ ההפצות שלי" }, BTN.menu] };
}

const JOB_STATE = {
  queued: "⏳ בתור",
  sending: "🚀 בשליחה",
  done: "✅ נשלחה לכל הקבוצות",
  stopped: "⏸️ נעצרה",
  paused: "⚠️ מושהית",
};

function jobStateText(job) {
  const done = job.requesters[job.doneBy - 1];
  const given = job.requesters[job.givenTo - 1];
  if (done) return `✅ ${done.name} ביצע${job.closed ? " · 🔒 סגורה" : ""}`;
  if (job.closed) return "🔒 סגורה";
  if (given?.status === "given") return `🤝 אצל ${given.name}`;
  if (job.stopReason === "request" && job.state === "stopped") return "⏸️ נעצרה: מישהו ביקש";
  if (job.stopReason === "disconnected") return "⚠️ מושהית: הוואטסאפ התנתק";
  if (job.stopReason === "restart") return "⚠️ מושהית: השרת עלה מחדש";
  return JOB_STATE[job.state] || job.state;
}

// כרטיס של הפצה אחת, עם כל הפעולות בתפריט
export function publishJobCard({ job }) {
  const total = job.groups.length;
  const failed = job.groups.filter((g) => g.status === "failed").length;
  let text = `📋 *הפצה ${job.id}* · ${jobStateText(job)}\n\n${job.text}\n\n`;
  text += `📤 נשלחה ל-${job.sent} מתוך ${total} קבוצות`;
  if (failed) text += ` · ${failed} לא קיבלו`;
  if (job.customerPhone) text += `\n📞 לקוח: ${localPhone(job.customerPhone)}`;
  text += job.price ? `\n💵 מחיר: ${job.price} ₪` : `\n💵 מחיר: לא ידוע (לעמלה באחוזים: *מחיר הפצה ${job.id}* ואז המחיר)`;
  if (job.fee) text += ` · עמלה ${job.fee} ₪`;
  text += job.requesters.length ? `\n\n🙋 *ביקשו:*\n${job.requesters.map(requesterLine).join("\n")}` : `\n\nעוד אף אחד לא ביקש.`;
  text += `\n\n✏️ לעריכה: *ערוך הפצה ${job.id}* ואחריו הנוסח החדש.`;
  if (job.requesters.length) {
    text += `\n🗑️ להסרת מבקש (בלי הודעה אליו): *${CMD.publishDismiss} ${job.id} 1* (המספר שלו ברשימה).`;
    if (job.requesters.some((r) => r.dismissed)) text += ` להחזרה: *${CMD.publishRestore} ${job.id} 1*.`;
  }

  const rows = [];
  if (job.state === "sending" || job.state === "queued") rows.push(row(`${CMD.publishStop} ${job.id}`, "⏹️ עצור", "השליחה לשאר הקבוצות נעצרת"));
  else if (job.pending) rows.push(row(`${CMD.publishResume} ${job.id}`, "▶️ המשך לשאר", `${job.pending} קבוצות שעוד לא קיבלו`));
  for (const r of job.requesters.filter((x) => !x.dismissed).slice(0, 5)) {
    if (r.status === "given") {
      rows.push(row(`${CMD.publishDone} ${job.id} ${r.n}`, `✅ ${r.name} ביצע`.slice(0, 24)));
      rows.push(row(`${CMD.publishCancelled} ${job.id} ${r.n}`, `❌ ${r.name} בסוף לא`.slice(0, 24)));
    } else if (r.status === "done" && !r.thanked) {
      rows.push(row(`${CMD.publishThanks} ${job.id} ${r.n}`, "💰 שלח תודה ועמלה", r.name));
      rows.push(row(`${CMD.publishCancelled} ${job.id} ${r.n}`, `↩️ ${r.name} בסוף לא`.slice(0, 24), "לא ביצע בסוף"));
    } else if (!job.doneBy && r.status !== "given") {
      rows.push(row(`${CMD.publishGive} ${job.id} ${r.n}`, `🤝 תן ל${r.name}`.slice(0, 24), r.status === "cancelled" ? "בסוף לא, קודם" : r.group || "בפרטי"));
    }
  }
  // הפעולות הקבועות תמיד נכנסות (עד 10 שורות בתפריט), והמבקשים ממלאים את השאר
  const fixed = [];
  if (job.takenPending) fixed.push(row(`${CMD.publishTaken} ${job.id}`, `📢 נ לשאר (${job.takenPending})`, "הנסיעה נתפסה: עדכון לשאר המבקשים"));
  if (!job.closed) fixed.push(row(`${CMD.publishClose} ${job.id}`, "🔒 סגור בלי תשלום", "בלי הודעת תודה לאף אחד"));
  fixed.push(row(`${CMD.publishAgain} ${job.id}`, "🔁 הפץ שוב", "הודעה חדשה לכל הרשימה"));
  fixed.push(row(`${CMD.publishDelete} ${job.id}`, "🧹 מחק מהרשימה שלי", "לא נוגע בקבוצות"));
  return {
    text,
    buttons: [{ id: CMD.myJobs, text: "🗂️ ההפצות שלי" }],
    menu: { label: "⚙️ פעולות", sections: [{ title: "מה לעשות?", rows: [...rows.slice(0, 10 - fixed.length), ...fixed] }] },
  };
}

export function myJobsCard({ jobs }) {
  if (!jobs.length) {
    return {
      text: "🗂️ *אין לך הפצות.*\nכתוב *הפץ* ואחריו הנסיעה.",
      buttons: [{ id: CMD.howPublish, text: "📖 איך מפיצים" }, BTN.menu],
    };
  }
  const shown = jobs.slice(0, 8);
  return {
    text: `🗂️ *ההפצות שלך*\n\n${shown.map((j, i) => `${i + 1}. ${firstLine(j.text)}\n    ${jobStateText(j)} · ${j.sent}/${j.groups.length} קבוצות · 🙋 ${j.requesters.length}`).join("\n")}`,
    menu: {
      label: "📋 פתח הפצה",
      sections: [{ title: "בחר הפצה", rows: shown.map((j, i) => row(`${CMD.publishJob} ${j.id}`, `${i + 1}. ${firstLine(j.text)}`.slice(0, 24), jobStateText(j).slice(0, 72))) }],
    },
    buttons: [BTN.menu],
  };
}

export function publishEditedCard({ job, pending }) {
  let text = `✏️ *הנוסח עודכן מעכשיו.*\n\n${job.text}\n\n`;
  text += pending
    ? `${pending} קבוצות שעוד לא קיבלו יקבלו את הנוסח החדש. ההודעות שכבר נשלחו נשארות כמו שהן.`
    : `ההודעות שכבר נשלחו נשארות כמו שהן. הנוסח החדש ישמש ב*הפץ שוב*.`;
  return { text, buttons: [{ id: `${CMD.publishJob} ${job.id}`, text: "📋 ההפצה" }] };
}

export function publishEditHintCard({ job }) {
  return {
    text:
      `✏️ *עריכת הפצה ${job.id}*\n\nהנוסח עכשיו:\n${job.text}\n\n` +
      `שלח *ערוך הפצה ${job.id}* ואחריו הנוסח החדש (אפשר בכמה שורות). שורה *לקוח: 05...* מעדכנת את מספר הלקוח.\n` +
      `העריכה חלה מעכשיו: הודעות שכבר יצאו לקבוצות לא משתנות.`,
    buttons: [{ id: `${CMD.publishJob} ${job.id}`, text: "📋 ההפצה" }],
  };
}

export function publishClosedCard({ job }) {
  return { text: `🔒 *הנסיעה ${job.id} נסגרה.*
בלי תשלום ובלי הודעה לאף אחד. מבקשים חדשים כבר לא ייקלטו.`, buttons: [{ id: CMD.myJobs, text: "🗂️ ההפצות שלי" }, BTN.menu] };
}

export function publishArchivedCard() {
  return { text: "🧹 ההפצה נמחקה מהרשימה שלך. ההודעות בקבוצות לא נמחקו.", buttons: [{ id: CMD.myJobs, text: "🗂️ ההפצות שלי" }, BTN.menu] };
}

const PAY_LABELS = [["bit", "ביט"], ["paybox", "פייבוקס"], ["bank", "העברה בנקאית"], ["other", "אחר"]];

export function publishSettingsCard({ settings, preview }) {
  const fee = settings.feeMode === "percent"
    ? (settings.percent ? `${settings.percent}% ממחיר הנסיעה` : "ללא")
    : (settings.fee ? `${settings.fee} ₪ קבוע` : "ללא");
  const pay = PAY_LABELS.map(([key, label]) => `• ${label}: ${settings.pay?.[key] || "—"}`).join("\n");
  return {
    text:
      `⚙️ *תשלום ועמלה*\n\n` +
      `💰 עמלה: ${fee}\n\n💳 *אמצעי תשלום:*\n${pay}\n\n` +
      `📝 תוספת להודעה: ${settings.thanks || "אין"}\n\n` +
      `*לשנות (שלח כאן):*\n` +
      `• *עמלה 10%* (אחוז מהנסיעה) או *עמלה 6* (סכום קבוע), *עמלה 0* בלי עמלה\n` +
      `• *ביט 050-1234567*\n• *פייבוקס* ואחריו מספר או קישור\n• *העברה* ואחריו פרטי חשבון\n• *תשלום* ואחריו כל דרך אחרת\n` +
      `• *נוסח תודה* ואחריו משפט נוסף\n` +
      `• *נוסח הודעה*: לכתוב את כל ההודעה בעצמך, בדיוק כמו שתרצה (${settings.template ? "יש לך נוסח משלך" : "עכשיו: ההודעה המוכנה"})\n\n` +
      `באחוזים: המחיר נלקח מהנסיעה. אם אין בה מחיר: *מחיר הפצה* מספר-ההפצה ואז המחיר.\n` +
      `אפשר גם באפליקציה: הגדרות > תשלום ועמלה.\n\n` +
      `*כך תיראה ההודעה (נסיעה של 180 ₪):*\n${preview}`,
    buttons: [{ id: CMD.myJobs, text: "🗂️ ההפצות שלי" }, BTN.menu],
  };
}

export function publishFinishedCard({ job }) {
  const total = job.groups.length;
  const failed = job.groups.filter((g) => g.status === "failed").length;
  const requests = job.requesters.length;
  let text;
  if (job.state === "done") text = `✅ *ההפצה הסתיימה.* נשלחה ל-${job.sent} מתוך ${total} קבוצות.`;
  else if (job.stopReason === "request") text = `⏸️ *ההפצה נעצרה כי מישהו ביקש.* נשלחה ל-${job.sent} מתוך ${total} קבוצות.`;
  else if (job.stopReason === "given") text = `🤝 *נתת את הנסיעה.* נשלחה ל-${job.sent} מתוך ${total} קבוצות.`;
  else if (job.stopReason === "disconnected") text = `⚠️ *הוואטסאפ שלך התנתק באמצע ההפצה.* נשלחה ל-${job.sent} מתוך ${total} קבוצות.`;
  else if (job.stopReason === "restart") text = `⚠️ *ההפצה הושהתה כי השרת עלה מחדש.* נשלחה ל-${job.sent} מתוך ${total} קבוצות.`;
  else text = `⏹️ *עצרת את ההפצה.* נשלחה ל-${job.sent} מתוך ${total} קבוצות.`;
  if (failed) text += `\n🚫 ${failed} קבוצות לא קיבלו (אולי רק מנהלים כותבים בהן).`;
  text += requests ? `\n🙋 ביקשו: ${requests}` : `\nעוד אף אחד לא ביקש.`;
  if (job.state !== "done" && job.pending) text += `\n\nמבקשים חדשים ימשיכו להגיע לכאן. אפשר להמשיך את השליחה מתי שתרצה.`;
  const buttons = [];
  // המשך תמיד אפשרי כשנשארו קבוצות, גם אחרי עצירה ידנית וגם אחרי שנתת למישהו
  if (job.state !== "done" && job.pending && !job.doneBy) {
    buttons.push({ id: `${CMD.publishResume} ${job.id}`, text: `▶️ המשך לשאר (${job.pending})` });
  }
  buttons.push({ id: `${CMD.publishJob} ${job.id}`, text: "📋 ההפצה" });
  if (buttons.length < 3) buttons.push({ id: CMD.myJobs, text: "🗂️ ההפצות שלי" });
  return { text, buttons };
}

export function publishListsCard({ publish }) {
  const lists = shownLists(publish?.lists || []);
  const lines = lists.map((l) => {
    if (!l.used) {
      return `➕ *רשימה חדשה* (${l.syncName}): *הוסף להפצה${listCommandSuffix(l.no)} 3 7*, או בוואטסאפ רשימה בשם *${l.syncName}*`;
    }
    const from = l.source === "whatsapp" ? " · מסונכרנת מוואטסאפ" : "";
    const groups = l.groups.map((g) => `   - ${g.name}`).join("\n");
    const wa = l.syncName && l.syncName !== l.name ? ` · בוואטסאפ: ${l.syncName}` : "";
    return `📋 *${l.name}* (${l.groups.length})${from}${wa}${groups ? `\n${groups}` : ""}`;
  });
  return {
    text:
      `${lines.join("\n\n")}\n\n` +
      `*לשנות:*\n` +
      `• בוואטסאפ: רשימה בשם *הפצה* (או *הפצה ב*, *הפצה ג* ועד *הפצה י*) במסננים שמעל הצ'אטים\n` +
      `• באפליקציה: הפצה > רשימות\n` +
      `• כאן: *הקבוצות שלי*, ואז *הוסף להפצה 3 7* או *הסר מהפצה ב 2*\n` +
      `• שם משלך: *שם להפצה ירושלים* או *שם להפצה ב צפון* (*מחק* מחזיר לשם הרגיל)`,
    buttons: [{ id: CMD.allGroups, text: "👥 הקבוצות שלי" }, { id: CMD.howPublish, text: "📖 איך מפיצים" }, BTN.menu],
  };
}

// כל הקבוצות של הנהג עם מספר, לעריכת הרשימות בהקלדה
export function allGroupsCard({ groups, lists }) {
  if (!groups) {
    return { text: "⚠️ אי אפשר לקרוא את הקבוצות שלך כרגע. ודא שהוואטסאפ מחובר ונסה שוב.", buttons: [BTN.menu] };
  }
  // סימון לפי אות הרשימה: [א] = הפצה, [ב] = הפצה ב...
  const marks = (id) => lists.filter((l) => l.groups.some((g) => g.id === id)).map((l) => `[${LIST_LETTERS[l.no - 1]}]`).join("");
  const shown = groups.slice(0, 150);
  const legend = lists.filter((l) => l.used).map((l) => `[${LIST_LETTERS[l.no - 1]}] = ${l.name}`).join(" · ");
  let text = `👥 *הקבוצות שלך* (${groups.length})\n${legend ? `${legend}\n` : ""}\n`;
  text += shown.map((g, i) => `${i + 1}. ${g.name}${g.locked ? " 🔇" : ""}${marks(g.id) ? ` ${marks(g.id)}` : ""}`).join("\n");
  if (groups.length > shown.length) text += `\n... ועוד ${groups.length - shown.length}. את השאר מוסיפים באפליקציה או ברשימה בוואטסאפ.`;
  text += `\n\n*להוסיף:* הוסף להפצה 3 7 12\n*להסיר:* הסר מהפצה 3\nלרשימה אחרת (עד 10): *הוסף להפצה ב 4*, *הוסף להפצה ד 5*...\n⭐ *קבוצה מועדפת 4*: כשאותה נסיעה מגיעה מכמה קבוצות, ת יישלח במועדפת.`;
  if (shown.some((g) => g.locked)) text += `\n🔇 = רק מנהלים שולחים בקבוצה, הפצה אליה לא תגיע.`;
  return { text, buttons: [{ id: CMD.publishLists, text: "📋 רשימות הפצה" }] };
}

export function listEditedCard({ list }) {
  return {
    text: `✅ *${list.name}* עודכנה: ${list.groups.length} קבוצות.\n${list.groups.map((g) => `• ${g.name}`).join("\n")}`,
    buttons: [{ id: CMD.allGroups, text: "👥 הקבוצות שלי" }, { id: CMD.publish, text: "📣 הפצת נסיעה" }],
  };
}

export function listSyncedCard(e) {
  let text;
  if (e.linked) {
    text =
      `✅ *הרשימה "${e.name}" חוברה מוואטסאפ:* ${e.groups.length} קבוצות.\n` +
      `${e.groups.map((g) => `• ${g.name}`).join("\n")}\n\n` +
      `מעכשיו כל הוספה או הסרה ברשימה בוואטסאפ מתעדכנת גם כאן.`;
  } else {
    text = `🔄 *"${e.name}" עודכנה מוואטסאפ.*`;
    if (e.added?.length) text += `\n➕ נוספו: ${e.added.join(", ")}`;
    if (e.removed?.length) text += `\n➖ הוסרו: ${e.removed.join(", ")}`;
    text += `\nעכשיו ${e.groups.length} קבוצות.`;
  }
  if (e.overflow) text += `\n\n⚠️ ברשימה בוואטסאפ יש יותר מ-50 קבוצות. נכנסו רק 50.`;
  return { text, buttons: [{ id: CMD.publishLists, text: "📋 רשימות הפצה" }] };
}

export function listAskMergeCard(e) {
  return {
    text:
      `📋 *מצאתי בוואטסאפ רשימה בשם "${e.name}"* (${e.waCount} קבוצות).\n` +
      `ברשימה "${e.name}" שלך בבוט כבר יש ${e.botCount} קבוצות.\n\nמה לעשות?`,
    buttons: [
      { id: `${CMD.listAnswer} החלף ${e.no}`, text: "🔄 להחליף" },
      { id: `${CMD.listAnswer} הוסף ${e.no}`, text: "➕ להוסיף" },
      { id: `${CMD.listAnswer} השאר ${e.no}`, text: "✋ לא לגעת" },
    ],
  };
}

export function listAskDeleteCard(e) {
  const why = e.reason === "deleted" ? "נמחקה בוואטסאפ" : `קיבלה בוואטסאפ שם אחר ("${e.newName}")`;
  return {
    text: `⚠️ *הרשימה "${e.name}" ${why}.*\nלמחוק גם את הרשימה בבוט?`,
    buttons: [
      { id: `${CMD.listAnswer} מחק ${e.no}`, text: "🗑️ למחוק" },
      { id: `${CMD.listAnswer} שמור ${e.no}`, text: "✋ להשאיר" },
    ],
  };
}

export function listAnsweredCard({ list }) {
  return {
    text: `👌 בוצע. ברשימה *${list.name}* יש עכשיו ${list.groups.length} קבוצות.`,
    buttons: [{ id: CMD.publishLists, text: "📋 רשימות הפצה" }],
  };
}

export function publishErrorCard(message) {
  return { text: `⚠️ ${message}`, buttons: [{ id: CMD.publish, text: "📣 הפצת נסיעה" }, BTN.menu] };
}

// עריכת כל הודעת החיוב: הנוסח עכשיו, והשדות שמתמלאים לבד
export function publishTemplateCard({ template, custom, fields }) {
  return {
    text:
      `✏️ *הודעת החיוב שלך* (${custom ? "נוסח משלך" : "ההודעה המוכנה"})\n\n${template}\n\n` +
      `*לשנות:* שלח *נוסח הודעה* ואחריו כל ההודעה, בדיוק כמו שתרצה שתישלח (אפשר בכמה שורות).\n` +
      `*שדות שמתמלאים לבד:* ${fields.map((f) => `{${f}}`).join(" ")}\n` +
      `שורה עם שדה ריק לא נשלחת (למשל {פייבוקס} כשלא מילאת פייבוקס).\n` +
      `לחזור להודעה המוכנה: *נוסח הודעה מחק*`,
    buttons: [{ id: CMD.publishSettings, text: "⚙️ תשלום ועמלה" }, BTN.menu],
  };
}


// ---------- מעקב עמלות ----------
const HE_MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
export const monthName = (month) => {
  const [y, m] = String(month || "").split("-").map(Number);
  return HE_MONTHS[m - 1] ? `${HE_MONTHS[m - 1]} ${y}` : String(month || "");
};
const shekel = (n) => `${Math.round((Number(n) || 0) * 100) / 100} ₪`;
const feeAge = (e) => (e.days <= 0 ? "היום" : e.days === 1 ? "אתמול" : `לפני ${e.days} ימים`);
const feeLine = (e, i) => {
  const reminded = e.reminders ? ` · 🔔 ${e.reminders === 1 ? "הוזכר" : `הוזכר ${e.reminders} פעמים`}` : "";
  return `${i + 1}. *${e.name}* · ${shekel(e.amount)} · ${feeAge(e)}${reminded}\n    🚕 ${e.route || "נסיעה"} (${e.jobId})`;
};

export function feesCard({ fees }) {
  const month = fees.month;
  let text = `💰 *העמלות שלך*\n\n`;
  if (!fees.unpaid.length && !fees.paid.length && !month.count) {
    text += `עוד אין עמלות רשומות.\nכל *שלח תודה ועמלה* אחרי שנהג ביצע נרשם כאן, ותוכל לסמן מי שילם.\n\n⚙️ סכום העמלה ואמצעי התשלום: *תשלום ועמלה*`;
    return { text, buttons: [{ id: CMD.publishSettings, text: "⚙️ תשלום ועמלה" }, { id: CMD.myJobs, text: "🗂️ ההפצות שלי" }, BTN.menu] };
  }
  text += `📅 *${monthName(month.month)}:* ${shekel(month.total)} מ-${month.count} נסיעות · שולם ${shekel(month.paidSum)}\n`;
  if (fees.unpaid.length) {
    const shown = fees.unpaid.slice(0, 15);
    text += `\n⏳ *לא שילמו (${fees.unpaidCount}) · ${shekel(fees.unpaidSum)}:*\n${shown.map(feeLine).join("\n")}`;
    if (fees.unpaid.length > shown.length) text += `\n…ועוד ${fees.unpaid.length - shown.length}`;
  } else {
    text += `\n✅ כולם שילמו. 👏`;
  }
  if (fees.paid.length) {
    text += `\n\n✅ *שילמו לאחרונה:* ${fees.paid.slice(0, 6).map((e) => `${e.name} ${shekel(e.amount)}`).join(" · ")}`;
  }
  text += `\n\n*לסמן ידנית:* *${CMD.feePaid} 12345 1* (מספר ההפצה ומספר המבקש). ביטול: *${CMD.feeUnpaid} 12345 1*`;
  text += `\n🔔 תזכורת עדינה (מהוואטסאפ שלך, לא יותר מפעם ב-12 שעות): *${CMD.feeRemind} 12345 1*`;
  text += `\n⏰ תזכורת אוטומטית: ${fees.remindDays ? `פועלת, אחרי ${fees.remindDays} ימים (פעם אחת)` : "כבויה"} · *${CMD.feeAuto} 3* / *${CMD.feeAuto} כבוי*`;
  const rows = fees.unpaid.slice(0, 8).map((e) => row(`${CMD.feePaid} ${e.jobId} ${e.n}`, `✅ ${e.name} שילם`.slice(0, 24), `${shekel(e.amount)} · ${e.route || ""}`.slice(0, 72)));
  if (fees.unpaid.some((e) => e.canRemind)) rows.push(row(CMD.feeRemindAll, "🔔 תזכורת לכולם", "הודעה עדינה לכל מי שלא שילם"));
  rows.push(row(CMD.feeMonth, "📊 סיכום חודשי", "כמה הרווחת מהפצות"));
  return {
    text,
    menu: { label: "💰 סמן / הזכר", sections: [{ title: "עמלות", rows: rows.slice(0, 10) }] },
    buttons: [{ id: CMD.debtors, text: "📒 לפי נהג" }, { id: CMD.feeMonth, text: "📊 סיכום חודשי" }, BTN.menu],
  };
}

export function feeMonthText(month, { title } = {}) {
  let text = `📊 *${title || `סיכום עמלות · ${monthName(month.month)}`}*\n\n`;
  if (!month.count) {
    text += `לא היו עמלות ב${monthName(month.month)}.`;
  } else {
    text += `💰 *הרווחת מהפצות: ${shekel(month.total)}* מ-${month.count} נסיעות\n`;
    text += `✅ שולם: ${shekel(month.paidSum)} (${month.paidCount})\n`;
    text += month.unpaidCount ? `⏳ עוד לא שולם: ${shekel(month.unpaidSum)} (${month.unpaidCount})\n` : `👏 הכול שולם\n`;
    if (month.top?.length > 1) text += `\n🏆 *הכי הרבה נסיעות ממך:*\n${month.top.slice(0, 3).map((t, i) => `${i + 1}. ${t.name} · ${t.count} נסיעות · ${shekel(t.total)}`).join("\n")}\n`;
  }
  const p = month.publish || {};
  if (p.published) text += `\n📣 הפצת ${p.published} נסיעות · 🙋 ${p.requesters} בקשות · ✅ ${p.done} בוצעו`;
  return text.trim();
}

export function feeMonthCard({ month, previous }) {
  let text = feeMonthText(month);
  if (previous?.count) text += `\n\n📅 ${monthName(previous.month)}: ${shekel(previous.total)} מ-${previous.count} נסיעות${previous.unpaidCount ? ` · ⏳ ${shekel(previous.unpaidSum)} לא שולם` : ""}`;
  return { text, buttons: [{ id: CMD.fees, text: "💰 מי שילם" }, BTN.menu] };
}

export function feeReminderSentCard({ name, text }) {
  return { text: `🔔 *נשלחה תזכורת ל${name}:*\n\n${text}`, buttons: [{ id: CMD.fees, text: "💰 עמלות" }, BTN.menu] };
}

export function feeRemindAllCard({ sent, failed, fees }) {
  let text = sent ? `🔔 *נשלחה תזכורת עדינה ל-${sent} נהגים.*` : `אין למי לשלוח עכשיו: כולם שילמו, או שקיבלו תזכורת ב-12 השעות האחרונות.`;
  if (failed) text += `\n⚠️ ${failed} לא נשלחו.`;
  if (fees.unpaidCount) text += `\n\n⏳ עוד לא שילמו: ${fees.unpaidCount} · ${shekel(fees.unpaidSum)}`;
  return { text, buttons: [{ id: CMD.fees, text: "💰 עמלות" }, BTN.menu] };
}

// מי שחייב לך עמלה שלח לך תמונה בפרטי: כנראה אישור העברה
// quote: מה שכתב, כשזו הודעה ("העברתי") ולא תמונה
export function feeReceiptCard({ name, fees, kind = "תמונה", quote = "" }) {
  const total = fees.reduce((a, e) => a + e.amount, 0);
  let text = quote
    ? `💬💰 *${name} כתב לך: "${String(quote).slice(0, 80)}". אולי שילם את העמלה!*\n\n`
    : `📸💰 *${name} שלח לך ${kind}. אולי אישור העברה על העמלה!*\n\n`;
  text += fees.slice(0, 5).map((e) => `• ${shekel(e.amount)} · 🚕 ${e.route || "נסיעה"} (${e.jobId}) · ${feeAge(e)}`).join("\n");
  if (fees.length > 1) text += `\n\nסך הכול פתוח: ${shekel(total)}`;
  text += `\n\nבדוק בצ'אט איתו שהסכום נכון ושהכסף באמת נכנס (בביט העברה יכולה להיות עדיין "ממתין"), ואז סמן ששילם.`;
  const buttons = fees.slice(0, 2).map((e) => ({ id: `${CMD.feePaid} ${e.jobId} ${e.n}`, text: `✅ שילם ${shekel(e.amount)}`.slice(0, 20) }));
  buttons.push({ id: CMD.fees, text: "💰 עמלות" });
  return { text, buttons };
}

// ---------- חובות לפי נהג ----------
const PAID_LABEL = { bit: "ביט", paybox: "פייבוקס", cash: "מזומן", bank: "העברה" };
const personArg = (p) => (p.phone ? localPhone(p.phone).replace(/\D/g, "") : p.key);
const daysText = (d) => (d <= 0 ? "מהיום" : d === 1 ? "מאתמול" : `${d} ימים`);

export function debtorsCard({ debtors }) {
  const { owing, clear } = debtors;
  if (!owing.length && !clear.length) {
    return { text: "📒 *חובות*\n\nעוד אין עמלות רשומות. כל \"שלח תודה ועמלה\" נרשם כאן.", buttons: [{ id: CMD.publishSettings, text: "⚙️ תשלום ועמלה" }, BTN.menu] };
  }
  let text = `📒 *חובות לפי נהג*\n`;
  if (owing.length) {
    text += `\n⏳ *${owing.length} חייבים לך ${shekel(debtors.owingSum)}:*\n`;
    text += owing.slice(0, 20).map((p, i) => `${i + 1}. *${p.name}*${p.phone ? ` ${localPhone(p.phone)}` : ""}\n    ${shekel(p.unpaidSum)} · ${p.unpaidCount} נסיעות · הכי ישן ${daysText(p.oldestDays)}${p.receiptAt ? " · 📸 שלח תמונה" : ""}${p.remindedAt ? " · 🔔 הוזכר" : ""}`).join("\n");
  } else {
    text += `\n✅ אף אחד לא חייב לך. 👏`;
  }
  if (clear.length) text += `\n\n✅ *סגרו הכול:* ${clear.slice(0, 8).map((p) => p.name).join(" · ")}`;
  text += `\n\n*לנהל נהג:* *${CMD.debtor} 0501234567* (כל הנסיעות שלו)`;
  text += `\n• *${CMD.settleDebt} 0501234567* (אפשר להוסיף ביט / פייבוקס / מזומן / העברה)`;
  text += `\n• *${CMD.remindDebt} 0501234567*: הודעה אחת עם כל החוב`;
  const rows = owing.slice(0, 8).map((p) => row(`${CMD.debtor} ${personArg(p)}`, `👤 ${p.name}`.slice(0, 24), `חייב ${shekel(p.unpaidSum)} · ${p.unpaidCount} נסיעות`));
  if (owing.some((p) => p.canRemind)) rows.push(row(CMD.feeRemindAll, "🔔 תזכורת לכל החייבים", "הודעה אחת עדינה לכל אחד"));
  rows.push(row(CMD.feeMonth, "📊 סיכום חודשי", "כמה הרווחת מהפצות"));
  return {
    text,
    menu: { label: "👤 בחר נהג", sections: [{ title: "חובות", rows: rows.slice(0, 10) }] },
    buttons: [{ id: CMD.fees, text: "💰 לפי נסיעה" }, BTN.menu],
  };
}

export function debtorCard({ debtor, note = "" }) {
  const p = debtor;
  let text = note ? `${note}\n\n` : "";
  text += `👤 *${p.name}*${p.phone ? ` · ${localPhone(p.phone)}` : ""}\n`;
  text += p.unpaidCount ? `⏳ *חייב ${shekel(p.unpaidSum)}* על ${p.unpaidCount} נסיעות (הכי ישנה ${daysText(p.oldestDays)})\n` : `✅ אין חוב פתוח\n`;
  text += `✅ שילם עד היום: ${shekel(p.paidSum)} (${p.paidCount})`;
  if (p.waivedCount) text += ` · 🎁 ויתרת על ${p.waivedCount}`;
  if (p.receiptAt) text += `\n📸 שלח לך תמונה, אולי אישור העברה`;
  const line = (f) => {
    const state = f.waived ? "🎁 ויתרת" : f.paid ? `✅ שולם${f.method ? ` ב${PAID_LABEL[f.method] || f.method}` : ""}` : "⏳ פתוח";
    return `• ${f.route || "נסיעה"} (${f.jobId} ${f.n}) · ${shekel(f.amount)} · ${state}`;
  };
  text += `\n\n${p.fees.slice(0, 15).map(line).join("\n")}`;
  text += `\n\n🎁 ויתור על נסיעה אחת: *${CMD.waiveFee} <הפצה> <מבקש>* (המספרים בסוגריים)`;
  const arg = personArg(p);
  const buttons = [];
  if (p.unpaidCount) buttons.push({ id: `${CMD.settleDebt} ${arg}`, text: `✅ סגור חוב ${shekel(p.unpaidSum)}`.slice(0, 20) });
  if (p.unpaidCount && p.canRemind && p.canContact) buttons.push({ id: `${CMD.remindDebt} ${arg}`, text: "🔔 תזכורת" });
  buttons.push({ id: CMD.debtors, text: "📒 כל החובות" });
  return { text, buttons: buttons.slice(0, 3) };
}

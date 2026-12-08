// בדיקה: צ'אט עם בוט של תחנה בטלגרם (נסיעה עם קישור t.me/<בוט>?start=...), בלי חיבור אמיתי
// 1. הודעה פרטית מבוט עוברת לאפליקציה, ולא נבדקת כנסיעה
// 2. הודעה פרטית מאדם (לא בוט) לא יוצאת לשום מקום
// 3. כפתורים: רק callback וכפתורי מקלדת, בלי קישורים ובלי שיתוף טלפון
// 4. סריקה תקופתית קוראת גם צ'אט עם בוט פעיל
// הרצה: node test-telegram-bot-chat.mjs
process.env.TELEGRAM_API_ID = process.env.TELEGRAM_API_ID || "1";
process.env.TELEGRAM_API_HASH = process.env.TELEGRAM_API_HASH || "x";

const tm = await import("./telegram-manager.js");

let failed = 0;
const check = (name, cond, extra = "") => {
  console.log(`${cond ? "✅" : "❌"} ${name}${extra ? "  " + extra : ""}`);
  if (!cond) failed++;
};

const A = "972521111111";
const events = [];
const delivered = [];
let active = new Set(["riderbot"]);
tm.setTelegramSystemCallbacks({
  getUserSearch: () => ({ active: true }),
  deliverRideAlert: async (...a) => { delivered.push(a); return { ok: true }; },
  botChat: (phone, ev) => { events.push({ phone, ...ev }); return true; },
  botChatActive: (_p, bot) => active.has(String(bot).toLowerCase()),
});

const BOT = { id: 55, bot: true, username: "RiderBot", firstName: "ריידר" };
const PERSON = { id: 66, bot: false, firstName: "דני" };
const client = (entities) => ({ getEntity: async (peer) => entities[peer?.userId] || null });
let n = 100;
const pm = (userId, text, extra = {}) => ({
  id: ++n, message: text, out: false, date: Math.floor(Date.now() / 1000), peerId: { className: "PeerUser", userId }, ...extra,
});
const handle = (c, m) => tm.__tgTest.handleIncomingTelegramMessage(c, A, m, "new_message");

// 1
await handle(client({ 55: BOT }), pm(55, "תוך כמה זמן?", {
  replyMarkup: { className: "ReplyInlineMarkup", rows: [{ buttons: [
    { className: "KeyboardButtonCallback", text: "5 דק'", data: Buffer.from("a") },
    { className: "KeyboardButtonUrl", text: "אתר", url: "https://x" },
  ] }] },
}));
check("הודעה מבוט עוברת לצ'אט באפליקציה", events.length === 1 && events[0].bot === "RiderBot" && events[0].text === "תוך כמה זמן?" && events[0].kind === "message" && events[0].me === false);
check("רק כפתור ה-callback (בלי קישור)", JSON.stringify(events[0].buttons) === JSON.stringify([[{ t: "5 דק'", k: "c", r: 0, c: 0 }]]));
check("הודעה פרטית לא נשלחת כנסיעה", delivered.length === 0);
// הודעה קצרה מהבוט ("✅") לא נבלעת
await handle(client({ 55: BOT }), pm(55, "✅"));
check("הודעה קצרה מהבוט נכנסת", events.length === 2 && events[1].text === "✅");

// 2
await handle(client({ 66: PERSON }), pm(66, "היי מה נשמע אחי"));
check("הודעה פרטית מאדם לא יוצאת לאפליקציה", events.length === 2);

// 3
const kb = tm.telegramButtonsOf({ className: "ReplyKeyboardMarkup", rows: [
  { buttons: [{ className: "KeyboardButton", text: "10 דקות" }, { className: "KeyboardButtonRequestPhone", text: "שתף טלפון" }] },
] });
check("מקלדת: טקסט כן, שיתוף טלפון לא", JSON.stringify(kb) === JSON.stringify([[{ t: "10 דקות", k: "k", r: 0, c: 0 }]]));
check("בלי כפתורים", tm.telegramButtonsOf(null) === undefined);
check("isPrivatePeer", tm.isPrivatePeer({ className: "PeerUser", userId: 1 }) && !tm.isPrivatePeer({ className: "PeerChannel", channelId: 1 }) && !tm.isPrivatePeer({ channelId: 7 }));

// 4. סריקה: בוט פעיל נקרא כבר בסבב הראשון (ההודעות האחרונות), בוט לא פעיל לא
events.length = 0;
const botMsgs = [pm(55, "הנסיעה שלך! 🎉", { id: 300 })];
const pollClient = {
  getEntity: async (peer) => ({ 55: BOT, 77: { id: 77, bot: true, username: "OtherBot" } })[peer?.userId] || null,
  getDialogs: async () => [
    { isUser: true, entity: BOT, id: 55, message: { id: 300 }, inputEntity: "RiderBot" },
    { isUser: true, entity: { bot: true, username: "OtherBot" }, id: 77, message: { id: 900 }, inputEntity: "OtherBot" },
  ],
  getMessages: async (who) => (who === "RiderBot" ? botMsgs : [pm(77, "ספאם", { id: 900 })]),
};
const st = { lastTop: new Map() };
await tm.pollTelegramOnce(pollClient, A, st);
check("סריקה: צ'אט עם בוט פעיל נקרא", events.length === 1 && events[0].text === "הנסיעה שלך! 🎉");
check("סריקה: בוט שלא ביקשת ממנו לא נקרא", !events.some((e) => e.bot === "OtherBot"));

// 5. הסדרן אישר: קישור וואטסאפ לסדרן (בטקסט, מוסתר, או בכפתור)
check("wa.me בטקסט", tm.whatsappPhoneOf({ message: "הסדרן התחיל איתך שיחה בפרטי https://wa.me/972521112222" }) === "972521112222");
check("קישור מוסתר", tm.whatsappPhoneOf({ message: "לחץ כאן", entities: [{ url: "https://api.whatsapp.com/send?phone=0521112222&text=x" }] }) === "972521112222");
check("כפתור קישור", tm.whatsappPhoneOf({ message: "x", replyMarkup: { rows: [{ buttons: [{ text: "וואטסאפ", url: "https://wa.me/+972521112222" }] }] } }) === "972521112222");
check("בלי קישור", tm.whatsappPhoneOf({ message: "תוך כמה זמן?" }) === undefined);
events.length = 0;
await handle(client({ 55: BOT }), pm(55, "✅ הסדרן התחיל איתך שיחה בפרטי", { entities: [{ url: "https://wa.me/972521112222" }] }));
check("האישור עובר לאפליקציה עם המספר של הסדרן", events[0]?.wa === "972521112222");

console.log(failed ? `\n❌ ${failed} נכשלו` : "\n✅ הכול עבר");
process.exit(failed ? 1 : 0);

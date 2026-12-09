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
check("כל הכפתורים: callback וגם קישור", JSON.stringify(events[0].buttons) === JSON.stringify([[{ t: "5 דק'", k: "c", r: 0, c: 0 }, { t: "אתר", k: "u", r: 0, c: 1, u: "https://x" }]]));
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
check("מקלדת: טקסט נשלח, שיתוף טלפון מוצג ונפתח רק בטלגרם", JSON.stringify(kb) === JSON.stringify([[{ t: "10 דקות", k: "k", r: 0, c: 0 }, { t: "שתף טלפון", k: "x", r: 0, c: 1 }]]));
const menu = tm.telegramButtonsOf({ className: "ReplyInlineMarkup", rows: [
  { buttons: [{ className: "KeyboardButtonWebView", text: "💎 בחירת מנוי", url: "https://app.example/sub" }] },
  { buttons: [{ className: "KeyboardButtonCallback", text: "תפריט ראשי", data: Buffer.from("m") }] },
  { buttons: [{ className: "KeyboardButtonCopy", text: "העתק קוד", copyText: "1234" }] },
] });
check("תפריט בוט: אפליקציית רשת, callback והעתקה", JSON.stringify(menu) === JSON.stringify([[{ t: "💎 בחירת מנוי", k: "w", r: 0, c: 0 }], [{ t: "תפריט ראשי", k: "c", r: 1, c: 0 }], [{ t: "העתק קוד", k: "y", r: 2, c: 0, u: "1234" }]]));
{
  const before = events.length;
  await handle(client({ 55: BOT }), pm(55, "", { media: { className: "MessageMediaVenue", geo: { className: "GeoPoint", lat: 31.75, long: 34.99 }, title: "איסוף", address: "נהר הירדן 5" } }));
  check("מיקום מהבוט: כתובת וניווט, לא 'קובץ'", events.length === before + 1 && events.at(-1).text === "📍 איסוף, נהר הירדן 5" && events.at(-1).location?.lat === 31.75 && events.at(-1).location?.lng === 34.99);
  await handle(client({ 55: BOT }), pm(55, "", { media: { className: "MessageMediaDocument", document: { attributes: [{ className: "DocumentAttributeFilename", fileName: "הסבר.pdf" }] } } }));
  check("קובץ מהבוט: עם השם שלו", events.at(-1).text === "📄 הסבר.pdf");
  await handle(client({ 55: BOT }), pm(55, "", { media: { className: "MessageMediaContact", firstName: "סדרן", lastName: "", phoneNumber: "0501234567" } }));
  check("איש קשר מהבוט: שם ומספר", events.at(-1).text === "👤 סדרן 0501234567");
}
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

// 6. "תן" בקבוצת טלגרם: תגובה בקבוצה וגם בפרטי לסדרן עם ציטוט, והצ'אט נפתח באפליקציה
{
  events.length = 0;
  const sent = [];
  const DISPATCHER = { className: "User", id: 4242, firstName: "יוסי", lastName: "סדרן", bot: false };
  const groupMsg = (sender) => ({
    id: 77, message: "פנימי שמש\nרמה ג לרמה א 40", replyMarkup: null,
    getSender: async () => sender,
    getInputSender: async () => ({ inputUser: sender.id }),
  });
  let current = groupMsg(DISPATCHER);
  const fake = {
    connected: true,
    getMessages: async () => [current],
    sendMessage: async (to, opts) => { sent.push({ to, ...opts }); return { id: 900 + sent.length, date: Math.floor(Date.now() / 1000) }; },
  };
  tm.__tgTest.setClient(A, fake);
  const info = { telegramChatId: -100555, telegramMsgId: 77, rideData: { cleanedText: "פנימי שמש\nרמה ג לרמה א 40 <מיידי>" } };
  const r = await tm.claimTelegramRide(A, info);
  check("נשלח תן בקבוצה כתגובה להודעה", sent[0]?.to === -100555 && sent[0].message === "תן" && sent[0].replyTo === 77);
  check("ונשלח תן בפרטי לסדרן עם הנסיעה מצוטטת", sent[1]?.to?.inputUser === 4242 && sent[1].parseMode === "html" && sent[1].message.startsWith("תן\n\n<blockquote>") && sent[1].message.includes("&lt;מיידי&gt;"));
  check("התשובה לנהג אומרת שנשלח גם בפרטי", r.ok && r.sentPrivate && r.sentGroup && r.message.includes("בפרטי ליוסי סדרן"));
  check("הצ'אט בפרטי נפתח באפליקציה", events[0]?.kind === "start" && events[0].bot === "u4242" && events[0].name === "יוסי סדרן" && events[0].id === 902);

  // "לא לבקש באישי": רק בקבוצה
  sent.length = 0; events.length = 0;
  await tm.claimTelegramRide(A, info, { groupOnly: true });
  check("לא לבקש באישי: רק בקבוצה", sent.length === 1 && sent[0].to === -100555 && events.length === 0);

  // "רק בפרטי": רק בפרטי
  sent.length = 0;
  await tm.claimTelegramRide(A, info, { privateFirst: true });
  check("רק בפרטי: בלי תגובה בקבוצה", sent.length === 1 && sent[0].to?.inputUser === 4242);

  // נסיעה מבוט או מערוץ: רק בקבוצה
  for (const who of [{ className: "User", id: 1, bot: true, username: "PostBot" }, { className: "Channel", id: 2 }]) {
    sent.length = 0;
    current = groupMsg(who);
    const rr = await tm.claimTelegramRide(A, info);
    check(`שולח שהוא ${who.className === "Channel" ? "ערוץ" : "בוט"}: בלי פרטי`, sent.length === 1 && rr.sentPrivate === false);
  }

  // הסדרן עונה בפרטי: נכנס לצ'אט רק כשהוא פעיל באפליקציה
  events.length = 0;
  active = new Set(["u4242"]);
  await handle(client({ 4242: DISPATCHER }), pm(4242, "סגור, תגיע לרמה ג 12"));
  check("תשובה של הסדרן בפרטי נכנסת לצ'אט", events[0]?.bot === "u4242" && events[0].text === "סגור, תגיע לרמה ג 12");
  active = new Set();
  events.length = 0;
  await handle(client({ 4242: DISPATCHER }), pm(4242, "עוד משהו"));
  check("אדם בלי צ'אט פעיל: לא נשמר כלום", events.length === 0);
}

// 7. נסיעה עם קישור / כפתור לבוט: "ת" שולח /start מהטלגרם של הנהג, והשיחה עם הבוט נפתחת באפליקציה
{
  const sent = [];
  const RIDER = { id: 88, bot: true, username: "riderbot_il_bot", firstName: "ריידר" };
  let current;
  const fake = {
    connected: true,
    getMessages: async () => [current],
    getEntity: async (who) => (who === "riderbot_il_bot" || who?.userId === 88 ? RIDER : null),
    sendMessage: async (to, opts) => { sent.push({ to, ...opts }); return { id: 700 + sent.length, date: Math.floor(Date.now() / 1000) }; },
  };
  tm.__tgTest.setClient(A, fake);

  // כפתור URL לבוט (כמו בלוג: "זוהה כפתור URL ... שולח /start ... לבוט @riderbot_il_bot")
  events.length = 0; sent.length = 0;
  current = { id: 50, message: "פנימי שמש 60", replyMarkup: { rows: [{ buttons: [{ text: "בקשת הנסיעה ↗️", url: "https://t.me/riderbot_il_bot?start=r_842482_7089_d7bf" }] }] } };
  let r = await tm.claimTelegramRide(A, { telegramChatId: -1001, telegramMsgId: 50 });
  check("כפתור קישור: /start בדיוק עם הקוד", r.ok && sent.length === 1 && sent[0].to === "riderbot_il_bot" && sent[0].message === "/start r_842482_7089_d7bf");
  check("כפתור קישור: הצ'אט עם הבוט נפתח באפליקציה", events[0]?.kind === "start" && events[0].bot === "riderbot_il_bot" && events[0].id === 701);

  // קישור בטקסט של הנסיעה (בלי כפתור): /start, ולא "תן" בקבוצה
  events.length = 0; sent.length = 0;
  current = { id: 51, message: "*שמש פנימי 70ש*\nבקישור ☚ t.me/prod_drivebot?start=t-828493905-0pen3d**", replyMarkup: null, getSender: async () => ({ className: "User", id: 5, firstName: "x" }) };
  r = await tm.claimTelegramRide(A, { telegramChatId: -1001, telegramMsgId: 51, rawText: current.message });
  check("קישור בטקסט: /start בלי תווים שנדבקו, בלי תן בקבוצה", r.ok && r.action === "bot_start_sent" && sent.length === 1 && sent[0].to === "prod_drivebot" && sent[0].message === "/start t-828493905-0pen3d");
  check("קישור בטקסט: הצ'אט נפתח", events[0]?.kind === "start" && events[0].bot === "prod_drivebot");

  // קישור מוסתר ("לחצו כאן")
  events.length = 0; sent.length = 0;
  current = { id: 52, message: "לחצו כאן לבקשת הנסיעה", entities: [{ url: "https://t.me/riderbot_il_bot?start=abc_1" }], replyMarkup: null };
  r = await tm.claimTelegramRide(A, { telegramChatId: -1001, telegramMsgId: 52 });
  check("קישור מוסתר: /start", r.ok && sent[0]?.message === "/start abc_1" && events[0]?.kind === "start");

  // הנהג לחץ על הקישור בטלפון בעצמו: ה-/start שלו נראה בשרת, והצ'אט נפתח
  events.length = 0;
  await handle(client({ 88: RIDER }), pm(88, "/start r_999", { out: true }));
  check("לחיצה בטלפון: הצ'אט עם הבוט נפתח", events[0]?.kind === "start" && events[0].bot === "riderbot_il_bot");
  events.length = 0;
  await handle(client({ 88: RIDER }), pm(88, "/start", { out: true }));
  check("/start בלי קוד: לא נפתח", events[0]?.kind !== "start");
}

console.log(failed ? `\n❌ ${failed} נכשלו` : "\n✅ הכול עבר");
process.exit(failed ? 1 : 0);

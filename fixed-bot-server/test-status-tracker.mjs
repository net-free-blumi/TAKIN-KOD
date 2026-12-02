// סטטוסים: אנשי קשר נאספים, סטטוס מוצג לכולם ולבוט עצמו, וצפיות נספרות לפי "נקרא"
import { createStatusTracker } from "./status-tracker.js";
import { runStatus } from "./broadcast-media.js";

let bad = 0;
const check = (cond, label) => { if (!cond) { bad++; console.log("❌", label); } else console.log("✅", label); };

let t = 1_700_000_000_000;
const tr = createStatusTracker({ now: () => t });

tr.addContacts([
  { id: "972501111111@s.whatsapp.net", name: "משה" },
  { id: "123456789012345@lid", phoneNumber: "972502222222@s.whatsapp.net", notify: "דוד" },
  { id: "123@lid" }, // בלי מספר - לא נכנס
]);
tr.addContact("972503333333", "יוסי");
check(tr.contacts().length === 3, "אנשי קשר נאספים (כולל מספר מתוך LID), בלי כפילויות ובלי מזהים בלי מספר");

// העלאת סטטוס: לכל אנשי הקשר + הבוט עצמו
const sent = [];
const sock = { sendMessage: async (jid, content, opts) => { sent.push({ jid, content, opts }); return { key: { id: `MSG${sent.length}` } }; } };
const r = await runStatus({ sock, audience: tr.contacts(), selfJid: "972555000001@s.whatsapp.net", message: "שלום לכולם" });
check(sent.length === 1 && sent[0].jid === "status@broadcast", "הסטטוס נשלח ל-status@broadcast");
check(sent[0].opts.statusJidList.includes("972555000001@s.whatsapp.net"), "הבוט עצמו ברשימה - הסטטוס מופיע גם בטלפון של הבוט");
check(sent[0].opts.statusJidList.length === 4, "כל אנשי הקשר ברשימה");
check(r.total === 3 && r.posts[0].id === "MSG1", "מוחזר מזהה ההודעה לספירת צפיות");

for (const p of r.posts) tr.addPost({ ...p, audience: 3 });
tr.onReceipts([
  { key: { remoteJid: "status@broadcast", id: "MSG1" }, receipt: { userJid: "972501111111@s.whatsapp.net", readTimestamp: 1700000100 } },
  { key: { remoteJid: "status@broadcast", id: "MSG1" }, receipt: { userJid: "972501111111@s.whatsapp.net", readTimestamp: 1700000200 } }, // אותו צופה שוב
  { key: { remoteJid: "status@broadcast", id: "MSG1" }, receipt: { userJid: "972502222222@s.whatsapp.net", receiptTimestamp: 1700000100 } }, // רק נמסר, לא נצפה
  { key: { remoteJid: "972509999999@s.whatsapp.net", id: "OTHER" }, receipt: { userJid: "972509999999@s.whatsapp.net", readTimestamp: 1700000100 } }, // הודעה אחרת, לא הסטטוס
]);
// כך וואטסאפ מדווח בפועל: הצ'אט הוא של הצופה, לא status@broadcast
tr.onMessageUpdates([{ key: { remoteJid: "972503333333@s.whatsapp.net", id: "MSG1" }, update: { status: 4 } }]);
const list = tr.list();
check(list[0].views === 2, "2 צפיות: צופה שחזר נספר פעם אחת, 'נמסר' בלי צפייה לא נספר");
check(list[0].viewers.some((v) => v.name === "משה") && list[0].viewers.some((v) => v.name === "יוסי"), "שמות הצופים מאנשי הקשר");
check(tr.removePost("MSG1") && !tr.hasPost("MSG1"), "מחיקת סטטוס מהרשימה");
tr.addPost({ id: "MSG1", kind: "text", preview: "x", audience: 3, at: t });
check(list[0].live === true, "סטטוס של היום מסומן 'באוויר'");
t += 25 * 60 * 60 * 1000;
check(tr.list()[0].live === false, "אחרי 24 שעות - פג");
t += 30 * 24 * 60 * 60 * 1000;
check(tr.list().length === 0, "סטטוסים ישנים מ-30 יום נמחקים מהרשימה");

console.log(bad ? `❌ ${bad} בדיקות נכשלו` : "✅ כל בדיקות הסטטוסים והצפיות עברו");
process.exit(bad ? 1 : 0);

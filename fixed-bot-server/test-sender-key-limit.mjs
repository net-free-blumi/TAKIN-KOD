// הצפנת קבוצה אמיתית של Baileys: אחרי דילוג על הודעות הרשומה נשארת קטנה, והפענוח ממשיך לעבוד
import { GroupCipher, GroupSessionBuilder } from "@whiskeysockets/baileys/lib/Signal/Group/index.js";
import { SenderKeyRecord } from "@whiskeysockets/baileys/lib/Signal/Group/sender-key-record.js";
import { installSenderKeyLimit, MAX_SKIPPED_KEYS } from "./sender-key-limit.js";

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "✅" : "❌"} ${name}`); if (!ok) failed++; };

// אותה שמירה כמו ב-libsignal.js של Baileys: JSON בתוך Buffer
function party() {
  const saved = new Map();
  const store = {
    loadSenderKey: async (n) => (saved.has(String(n)) ? SenderKeyRecord.deserialize(saved.get(String(n))) : new SenderKeyRecord()),
    storeSenderKey: async (n, rec) => saved.set(String(n), Buffer.from(JSON.stringify(rec.serialize()), "utf-8")),
  };
  return { store, size: () => saved.get("g").length, keys: () => SenderKeyRecord.deserialize(saved.get("g")).senderKeyStates.map((s) => s.senderKeyStateStructure.senderMessageKeys.length) };
}
const name = { toString: () => "g" };
const sender = party();
const phone = party();
const skdm = await new GroupSessionBuilder(sender.store).create(name);
await new GroupSessionBuilder(phone.store).process(name, skdm);
const out = new GroupCipher(sender.store, name);
const inn = new GroupCipher(phone.store, name);
const messages = [];
const encrypt = async (n) => { for (let i = 0; i < n; i++) messages.push(await out.encrypt(Buffer.from(`הודעה ${messages.length}`))); };
const reads = async (i) => (await inn.decrypt(messages[i])).toString() === `הודעה ${i}`;

await encrypt(801);
check("הודעה ראשונה מפוענחת", await reads(0));
// רשומה מנופחת כמו שנשמרה עד היום: בלי ההגבלה
check("אחרי דילוג על 700 הודעות ההודעה הבאה מפוענחת", await reads(701));
const before = phone.size();
check(`בלי הגבלה נשמרים כל המפתחות שדולגו (${phone.keys()[0]})`, phone.keys()[0] > 1300);

// Baileys rc14 לא מצליח להשתמש במפתח שנשמר מהודעה שדולגה (ה-seed חוזר מ-JSON כאובייקט ולא כ-Buffer).
// אם הבדיקה הזו תיכשל אחרי שדרוג: המפתחות כבר שימושיים, וכדאי להגדיל את MAX_SKIPPED_KEYS
const lateFails = await reads(700).then(() => false, () => true);
check("הודעה באיחור לא מפוענחת גם בלי ההגבלה, כלומר ההגבלה לא גורעת כלום", lateFails);

installSenderKeyLimit();
installSenderKeyLimit(); // התקנה כפולה לא משנה כלום
check("רשומה מנופחת קיימת ממשיכה לפענח", await reads(702));
check(`הרשומה התנקתה לבד (${Math.round(before / 1024)}KB -> ${Math.round(phone.size() / 1024)}KB)`, phone.keys()[0] === MAX_SKIPPED_KEYS && phone.size() < before / 10);
check("דילוג נוסף והמשך", await reads(800));
check(`אחרי דילוג נוסף הרשומה נשארת קטנה (${phone.keys()[0]})`, phone.keys()[0] <= MAX_SKIPPED_KEYS);
await encrypt(3);
check("הודעות חיות אחרי זה מפוענחות", (await reads(801)) && (await reads(802)) && (await reads(803)));


// שולח שהוא בוט של Baileys: כל הודעה שלו מקדמת את המונה ב-2, ולכן גם בלי שום דילוג נשאר מפתח מיותר מכל הודעה
await encrypt(300);
let allRead = true;
for (let i = 804; i < 1104; i++) allRead &&= await reads(i);
check(`300 הודעות רצופות מבוט: כולן מפוענחות והרשומה לא גדלה (${phone.keys()[0]})`, allRead && phone.keys()[0] <= MAX_SKIPPED_KEYS);

console.log(failed ? `\n❌ ${failed} נכשלו` : "\n✅ הכל עבר");
process.exit(failed ? 1 : 0);

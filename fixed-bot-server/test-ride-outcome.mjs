// בדיקות: "קיבלתי / לא קיבלתי" אחרי בקשה, חלון כפילויות לכל נהג, וסטטוס מהאתר
import assert from "node:assert/strict";
import * as ui from "./bot-ui.js";
import { cleanFee, feeLabel, feeOf, parseFeeInput } from "./ride-fee.js";
import { buildWeeklySummaryText } from "./weekly-summary.js";
import { cardToText } from "./interactive.js";
import { createDeduper } from "./dedupe.js";
import { parseFilters, readFilters } from "./driver-app-filters.js";
import { planStatus, runStatus, STATUS_JID, STATUS_COLORS } from "./broadcast-media.js";

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log(`✓ ${name}`);
};

await test("אחרי בקשה: רק קיבלתי / לא קיבלתי, עם מזהה ההתראה", () => {
  const card = ui.claimSentCard("✋ נשלח", "ABC123");
  assert.equal(card.buttons.length, 2);
  assert.deepEqual(card.buttons.map((b) => b.id), ["got:ABC123", "miss:ABC123"]);
  assert.ok(card.buttons.every((b) => b.text.length <= 24));
  assert.ok(!card.menu);
  // כטקסט רגיל: מילים שאפשר להקליד, לא מזהים
  const text = cardToText(card);
  assert.ok(text.includes("*קיבלתי*") && text.includes("*לא קיבלתי*") && !text.includes("got:"));
});

await test("בלי מזהה התראה: טקסט בלבד, בלי כפתורים", () => {
  assert.deepEqual(ui.claimSentCard("x", null), { text: "x" });
});

await test("קיבלתי: בלי שאלות נוספות", () => {
  assert.ok(!ui.rideGotCard().buttons);
});

await test("לא קיבלתי: שאלה אחת, למחוק מהרשימה או להשאיר", () => {
  const card = ui.rideMissedAskCard("ABC123");
  assert.match(card.text, /למחוק/);
  assert.deepEqual(card.buttons.map((b) => b.id), ["del:ABC123", "keep:ABC123"]);
  assert.ok(card.buttons.every((b) => b.text.length <= 24));
  assert.ok(ui.OUTCOME_WORDS.remove.includes(card.buttons[0].say));
  assert.ok(ui.OUTCOME_WORDS.keep.includes(card.buttons[1].say));
});

await test("כפילויות: ברירת מחדל 5 דקות", () => {
  const d = createDeduper(null);
  const text = "נסיעה מרמה ד לירושלים 80 שח עכשיו";
  const t0 = 1_000_000;
  assert.equal(d.check(text, "972500000001", t0).duplicate, false);
  assert.equal(d.check(text, "972500000001", t0 + 4 * 60_000).duplicate, true);
  // הבדיקה מרעננת את הזמן, ולכן בודקים 6 דקות אחרי הפעם האחרונה
  assert.equal(d.check(text, "972500000001", t0 + 10 * 60_000 + 1).duplicate, false);
});

await test("כפילויות: חלון שונה לכל נהג", () => {
  const windows = { "972500000001": 2 * 60_000, "972500000002": 30 * 60_000 };
  const d = createDeduper(null, { windowFor: (scope) => windows[scope] || null });
  const text = "נסיעה מרמה ד לירושלים 80 שח עכשיו";
  const t0 = 1_000_000;
  d.check(text, "972500000001", t0);
  d.check(text, "972500000002", t0);
  assert.equal(d.check(text, "972500000001", t0 + 3 * 60_000).duplicate, false, "2 דקות: אחרי 3 דקות מגיעה שוב");
  assert.equal(d.check(text, "972500000002", t0 + 20 * 60_000).duplicate, true, "30 דקות: אחרי 20 דקות עדיין חסומה");
});

await test("הגדרת הנהג: dedupeMinutes מתוך האפשרויות בלבד", () => {
  assert.equal(readFilters(null).dedupeMinutes, 5);
  assert.equal(parseFilters({ dedupeMinutes: 15 }, null).dedupeMinutes, 15);
  assert.throws(() => parseFilters({ dedupeMinutes: 7 }, null));
  assert.throws(() => parseFilters({ dedupeMinutes: "abc" }, null));
});

await test("סטטוס: טקסט בלבד הוא סטטוס טקסט אחד", () => {
  assert.deepEqual(planStatus("שלום", []), [{ text: "שלום" }]);
  assert.deepEqual(planStatus("", []), []);
});

await test("סטטוס: הטקסט ככיתוב של התמונה הראשונה, וקובץ PDF נדחה", () => {
  const img = { id: "a", kind: "image" };
  const vid = { id: "b", kind: "video" };
  const plan = planStatus("שלום", [img, vid]);
  assert.equal(plan.length, 2);
  assert.equal(plan[0].caption, "שלום");
  assert.equal(plan[1].caption, "");
  assert.throws(() => planStatus("x", [{ id: "c", kind: "document" }]));
});

await test("סטטוס: נשלח ל-status@broadcast ורק לנהגים שנבחרו", async () => {
  const sent = [];
  const sock = { sendMessage: async (jid, content, options) => sent.push({ jid, content, options }) };
  const targets = [{ phone: "972500000001", name: "א" }, { phone: "972500000002", name: "ב" }];
  const media = [{ id: "a", kind: "image", mime: "image/jpeg", path: "x" }];
  const r = await runStatus({ sock, targets, message: "היי", media, readFile: () => Buffer.from("img") });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].jid, STATUS_JID);
  assert.deepEqual(sent[0].options.statusJidList, ["972500000001@s.whatsapp.net", "972500000002@s.whatsapp.net"]);
  assert.equal(sent[0].content.caption, "היי");
  assert.equal(r.sentCount, 2);

  sent.length = 0;
  await runStatus({ sock, targets, message: "טקסט", color: STATUS_COLORS[2] });
  assert.equal(sent[0].content.text, "טקסט");
  assert.equal(sent[0].options.backgroundColor, STATUS_COLORS[2]);
});

await test("עמלת סדרן: הקלדה של אחוז, שקלים ובלי", () => {
  assert.deepEqual(parseFeeInput("15%"), { pct: 15 });
  assert.deepEqual(parseFeeInput("15 אחוז"), { pct: 15 });
  assert.deepEqual(parseFeeInput("20"), { amount: 20 });
  assert.deepEqual(parseFeeInput("20 ₪"), { amount: 20 });
  assert.deepEqual(parseFeeInput("12.5 שקל"), { amount: 12.5 });
  assert.deepEqual(parseFeeInput("בלי"), { none: true });
  assert.deepEqual(parseFeeInput("0"), { none: true });
  assert.equal(parseFeeInput("שמש ים 180"), null);
  assert.equal(parseFeeInput("150%"), null);
  assert.throws(() => cleanFee({ pct: -1 }));
  assert.equal(feeOf({ price: 150, fee: { pct: 12 } }), 18);
  assert.equal(feeOf({ price: null, fee: { pct: 12 } }), 0);
  assert.equal(feeOf({ price: 150, fee: { amount: 20 } }), 20);
  assert.equal(feeOf({ price: 150, fee: { none: true } }), 0);
  assert.equal(feeOf({ price: 150 }), 0);
  assert.equal(feeLabel({ price: 150, fee: { pct: 12 } }), "12% (18 ₪)");
});

await test("תותים נשאלים פעם אחת: אחרי שענית, קיבלתי רק מזכיר", () => {
  const card = ui.rideGotCard({ alertId: "A1", price: 150, defaultPct: 12, fee: { pct: 12 }, label: "12% (18 ₪)" });
  assert.equal(card.buttons, undefined);
  assert.ok(card.text.includes("תותים: 12% (18 ₪) לסדרן") && !card.text.includes("כמה תותים"));
  const none = ui.rideGotCard({ alertId: "A1", price: 0, defaultPct: 12, fee: { none: true }, label: "בלי עמלה" });
  assert.ok(none.text.includes("בלי תותים לנסיעה הזו") && !none.buttons);
});

await test("קיבלתי: שואל כמה תותים, עם 12% ברירת מחדל, אחר ובלי", () => {
  const card = ui.rideGotCard({ alertId: "A1", price: 150, defaultPct: 12 });
  assert.deepEqual(card.buttons.map((b) => b.id), ["feep:12:A1", "feeo:A1", "feen:A1"]);
  assert.equal(card.buttons[0].text, "✂️ 12% (18 ₪)");
  assert.ok(card.buttons.every((b) => b.text.length <= 24));
  const text = cardToText(card);
  assert.ok(text.includes("*תותים 12%*") && text.includes("*תותים אחר*") && text.includes("*בלי תותים*"));
  // בלי מחיר: רק האחוז
  assert.equal(ui.rideGotCard({ alertId: "A1", price: 0, defaultPct: 10 }).buttons[0].text, "✂️ 10%");
  // בלי נסיעה מוכרת: כמו פעם
  assert.deepEqual(ui.rideGotCard(null), { text: "✅ *מעולה, סימנתי שקיבלת.* נסיעה טובה! 🚕" });
  // הסדרן אישר: אותה שאלה מתחת להודעה
  const approved = ui.withFeeQuestion(ui.dispatcherApprovedCard({ route: "א ← ב" }), { alertId: "A2", price: 50, defaultPct: 12 });
  assert.ok(approved.text.startsWith("✅ *קיבלת את הנסיעה!*") && approved.buttons.length === 3);
  const saved = ui.rideFeeSavedCard({ label: "12% (18 ₪)", price: 150, amount: 18, fee: { pct: 12 } });
  assert.ok(saved.text.includes("נשאר לך: 132 ₪"));
});

await test("סיכומים: הכנסה, עמלות ונטו", () => {
  const text = buildWeeklySummaryText({ days: ["2026-12-06"], rides: { received: 3, done: 2, income: 300, fee: 36, net: 264 } });
  assert.ok(text.includes("✂️ עמלות לסדרנים: 36 ₪") && text.includes("נשאר לך: 264 ₪"));
  const plain = buildWeeklySummaryText({ days: ["2026-12-06"], rides: { received: 3, done: 2, income: 300 } });
  assert.ok(plain.includes("💰 הכנסה: 300 ₪") && !plain.includes("עמלות"));
  const month = ui.monthMoneyCard({ today: { count: 0 }, month: { count: 2, income: 300, fee: 36, net: 264 } });
  assert.ok(month.text.includes("נשאר 264 ₪"));
});

console.log(`\n✅ ${passed} בדיקות עברו`);

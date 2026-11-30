// בדיקות לעורך הבוט: העריכות מהאתר חלות על ההודעות שנשלחות לנהגים
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.BOT_TEXTS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bot-texts-")), "bot-texts.json");
const ui = await import("./bot-ui.js");
const { applyBotTexts, saveBotTexts, getBotTexts } = await import("./bot-texts.js");
const { sendCard } = await import("./interactive.js");
const { botScreens } = await import("./bot-ui-catalog.js");

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed++;
  console.log(`✓ ${name}`);
};

const search = { active: true, searches: [{ displayText: "פנוי שמש", mode: "city_all", origin: "בית שמש" }] };

await test("בלי עריכות: הכרטיס זהה למקור", () => {
  const card = ui.awaitingApprovalCard({ name: "דוד" });
  assert.deepEqual(applyBotTexts(card), card);
});

await test("שורה שנערכה מוחלפת, ושורה ריקה נמחקת", () => {
  const texts = {
    lines: { "ברגע שתאושר, תקבל כאן כפתור לחיבור.": "ברגע שתאושר תקבל הודעה.", "📩 *בקשת ההצטרפות שלך נשלחה למנהל.*": "" },
    buttons: {}, rows: {}, order: {}, hidden: [],
  };
  const out = applyBotTexts(ui.awaitingApprovalCard({ name: "דוד" }), texts);
  assert.match(out.text, /ברגע שתאושר תקבל הודעה\./);
  assert.doesNotMatch(out.text, /בקשת ההצטרפות שלך נשלחה/);
  assert.match(out.text, /שלום דוד/, "שורה עם שם הנהג נשארת");
});

await test("שם כפתור משתנה בכל המסכים", () => {
  const texts = { lines: {}, buttons: { "📋 תפריט": "📋 לתפריט" }, rows: {}, order: {}, hidden: [] };
  assert.equal(applyBotTexts(ui.howSearchCard(), texts).buttons[0].text, "📋 לתפריט");
  assert.equal(applyBotTexts(ui.menuCard({ linkState: "connected", search }), texts).menu.label, "📋 לתפריט");
});

await test("תפריט: סדר, שם, תיאור והסתרה", () => {
  const texts = {
    lines: {}, buttons: {},
    rows: { [ui.CMD.searches]: { title: "🔎 החיפושים", description: "רשימה" } },
    order: { "חיפוש": [ui.CMD.searches, ui.CMD.stop, ui.CMD.howSearch] },
    hidden: [ui.CMD.howSearch],
  };
  const sec = applyBotTexts(ui.menuCard({ linkState: "connected", search }), texts).menu.sections.find((s) => s.title === "חיפוש");
  assert.deepEqual(sec.rows.map((r) => r.id), [ui.CMD.searches, ui.CMD.stop]);
  assert.equal(sec.rows[0].title, "🔎 החיפושים");
  assert.equal(sec.rows[0].description, "רשימה");
});

await test("שמירה: נשמר לקובץ, ונתונים לא תקינים נזרקים", () => {
  const saved = saveBotTexts({ lines: { "א": "ב", "ג": "ג" }, buttons: { "x": "שם ארוך מאוד מאוד מאוד מאוד מאוד מאוד" }, hidden: ["a", "a"], junk: 1 });
  assert.deepEqual(saved.lines, { "א": "ב" });
  assert.equal(saved.buttons.x.length, 24);
  assert.deepEqual(saved.hidden, ["a"]);
  assert.deepEqual(getBotTexts(), saved);
  assert.ok(fs.existsSync(process.env.BOT_TEXTS_FILE));
});

await test("sendCard שולח את הגרסה הערוכה", async () => {
  saveBotTexts({ lines: { "🔴 *תפוס* (אין חיפוש פעיל)": "🔴 *אין חיפוש*" }, buttons: {}, rows: {}, order: {}, hidden: [] });
  const sent = [];
  const sock = { sendMessage: async (jid, content) => sent.push(content) }; // בלי relayMessage: נשלח כטקסט
  await sendCard(sock, "x@s.whatsapp.net", ui.menuCard({ linkState: "connected", search: { active: false, searches: [] } }));
  assert.match(sent[0].text, /🔴 \*אין חיפוש\*/);
  saveBotTexts({});
});

await test("ההדמיה: כל המסכים נוצרים בלי שגיאה", () => {
  const screens = botScreens();
  assert.ok(screens.length >= 40);
  assert.deepEqual(screens.filter((s) => s.error).map((s) => s.id), []);
});

console.log(`\n✅ ${passed} בדיקות עברו`);

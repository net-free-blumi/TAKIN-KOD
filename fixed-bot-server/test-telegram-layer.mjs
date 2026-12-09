// בדיקות: הסכמה החדשה של טלגרם (telegram-layer/api.tl) נטענת לפני הספרייה, והודעה עם כפתורים צבעוניים
// (מה שדרייבוט שולח, ושהשכבה הישנה קיבלה כ"לא נתמכת") נקראת עם הטקסט והכפתורים
//   node test-telegram-layer.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { useNewTelegramLayer, setTelegramLayerNumber, telegramLayerSchema } from "./telegram-layer.js";

const layer = useNewTelegramLayer();
const { Api } = await import("telegram");
setTelegramLayerNumber(layer);
const require = createRequire(import.meta.url);
const { BinaryReader } = require("telegram/extensions/BinaryReader.js");
const tm = await import("./telegram-manager.js");

let passed = 0;
const check = (name, fn) => {
  fn();
  passed++;
  console.log(`✅ ${name}`);
};

check("השכבה החדשה נטענה ונשלחת בחיבור", () => {
  assert.equal(layer, telegramLayerSchema().layer);
  assert.ok(layer >= 228);
  assert.equal(require("telegram/tl/AllTLObjects.js").LAYER, layer);
  assert.ok(Api.KeyboardButtonStyle && Api.MessageMediaToDo);
});

check("הודעת בוט עם כפתורים צבעוניים: טקסט וכפתורים נקראים (לא 'לא נתמכת')", () => {
  const style = new Api.KeyboardButtonStyle({ bgPrimary: true });
  const msg = new Api.Message({
    id: 7, peerId: new Api.PeerUser({ userId: 55n }), date: 1, message: "זמן? | ממתין לשליחת זמן:",
    replyMarkup: new Api.ReplyInlineMarkup({ rows: [
      new Api.KeyboardButtonRow({ buttons: [new Api.KeyboardButtonCallback({ text: "🔍 | חיפוש נסיעות", data: Buffer.from("s"), style })] }),
      new Api.KeyboardButtonRow({ buttons: [new Api.KeyboardButtonUrl({ text: "זמן?", url: "https://t.me/x", style })] }),
    ] }),
  });
  const back = new BinaryReader(msg.getBytes()).tgReadObject();
  assert.equal(back.className, "Message");
  assert.equal(back.message, "זמן? | ממתין לשליחת זמן:");
  assert.equal(back.replyMarkup.rows[0].buttons[0].style.bgPrimary, true);
  assert.deepEqual(tm.telegramButtonsOf(back.replyMarkup), [
    [{ t: "🔍 | חיפוש נסיעות", k: "c", r: 0, c: 0 }],
    [{ t: "זמן?", k: "u", r: 1, c: 0, u: "https://t.me/x" }],
  ]);
});

check("הודעה עשירה של דרייבוט (כותרת, קו מפריד, ציטוט, רשימה): הטקסט מגיע לאפליקציה", () => {
  assert.ok(layer >= 228 && Api.RichMessage);
  const plain = (text) => new Api.TextPlain({ text });
  const msg = new Api.Message({
    id: 8, peerId: new Api.PeerUser({ userId: 55n }), date: 1, message: "",
    media: new Api.MessageMediaUnsupported(),
    richMessage: new Api.RichMessage({ photos: [], documents: [], blocks: [
      new Api.PageBlockHeader({ text: new Api.TextBold({ text: plain("נסיעה ממיקומך") }) }),
      new Api.PageBlockDivider(),
      new Api.PageBlockBlockquote({ text: new Api.TextConcat({ texts: [plain("זיהוי הכתובת "), new Api.TextItalic({ text: plain("עובד ב-90%") })] }), caption: new Api.TextEmpty() }),
      new Api.PageBlockList({ items: [new Api.PageListItemText({ text: plain("בני ברק ← ירושלים") })] }),
    ] }),
  });
  const back = new BinaryReader(msg.getBytes()).tgReadObject();
  assert.equal(back.className, "Message");
  assert.equal(tm.botChatText(back), "נסיעה ממיקומך\n―――\n┃ זיהוי הכתובת עובד ב-90%\n• בני ברק ← ירושלים");
  // הודעה רגילה לא משתנה
  assert.equal(tm.botChatText(new Api.Message({ id: 9, peerId: new Api.PeerUser({ userId: 55n }), date: 1, message: "שלום" })), "שלום");
});

console.log(`\n${passed}/3 עברו`);
process.exit(0);

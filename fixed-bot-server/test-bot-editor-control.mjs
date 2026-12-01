// עורך הבוט: כיבוי פקודה (הכפתורים והשורות שלה נעלמים, והבוט מזהה שהיא כבויה) ומחיקת כפתור בכל המסכים
import { COMMANDS, menuCard } from "./bot-ui.js";
import { commandKeyOf, isCommandDisabled, applyBotTexts } from "./bot-texts.js";

let bad = 0;
const check = (cond, label) => { if (!cond) { bad++; console.log("❌", label); } else console.log("✅", label); };
const T = (patch) => ({ lines: {}, buttons: {}, rows: {}, order: {}, hidden: [], hiddenButtons: [], disabledCommands: [], disabledReply: "", ...patch });

check(COMMANDS.length > 30 && COMMANDS.every((c) => c.words.length), "כל הפקודות ברשימה, ולכל אחת מילים");
check(COMMANDS.find((c) => c.key === "menu")?.locked, "התפריט נעול (אי אפשר לכבות)");
check(commandKeyOf("שלח הפצה 2") === "publishSend", "פקודה עם מספר מזוהה");
check(commandKeyOf("תפריט") === "menu" && commandKeyOf("עזרה") === "menu", "מילה נרדפת מזוהה");
check(commandKeyOf("פנוי שמש") === null, "חיפוש רגיל אינו פקודה");
check(commandKeyOf("תפוסה בשמש") === null, "מילה שרק מתחילה כמו פקודה - לא פקודה");

const texts = T({ disabledCommands: ["stop"], hiddenButtons: ["📖 מדריך"] });
check(isCommandDisabled("תפוס", texts), "פקודה כבויה מזוהה");
check(!isCommandDisabled("החיפושים שלי", texts), "פקודה אחרת לא כבויה");

const card = { text: "x", buttons: [{ id: "תפוס", text: "🛑 תפוס" }, { id: "תפריט", text: "📋 תפריט" }, { id: "מדריך", text: "📖 מדריך" }] };
const out = applyBotTexts(card, texts);
check(out.buttons.length === 1 && out.buttons[0].text === "📋 תפריט", "כפתור של פקודה כבויה וכפתור שנמחק - לא מוצגים");

const menu = menuCard({ linkState: "connected", search: { active: true, searches: [{ displayText: "פנוי שמש" }] } });
const allRows = (c) => (c.menu?.sections || []).flatMap((s) => s.rows.map((r) => r.id));
check(allRows(menu).includes("תפוס"), "במקור: 'תפוס' בתפריט");
check(!allRows(applyBotTexts(menu, texts)).includes("תפוס"), "אחרי כיבוי: 'תפוס' נעלם מהתפריט");

console.log(bad ? `❌ ${bad} בדיקות נכשלו` : "✅ כל בדיקות השליטה בעורך הבוט עברו");
process.exit(bad ? 1 : 0);

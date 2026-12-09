// חיפוש לפי מיקום: פקודות, ונסיעות שבתוך הרדיוס / מחוצה לו. הרצה: node test-near-search.mjs
import { parseNearCommand, nearVerdict, rememberLocation, lastLocation } from "./near-search.js";
import { matchesAnySearch, isSearchCommand } from "./matcher.js";

let failed = 0;
let passed = 0;
const check = (name, ok, info = "") => {
  if (ok) passed++;
  else {
    failed++;
    console.log(`❌ ${name} ${info}`);
  }
};

// פקודות
const cmd = (text, here = null) => parseNearCommand(text, { here });
check("סביב חשמונאים 5", cmd("סביב חשמונאים 5")?.search?.radiusKm === 5 && cmd("סביב חשמונאים 5").search.place === "חשמונאים");
check("ברירת מחדל 5 ק\"מ", cmd("סביב חשמונאים").search.radiusKm === 5);
check("פ ליד מוע 8 קמ", cmd("פ ליד מוע 8 קמ").search.place === "מודיעין עילית" && cmd("פ ליד מוע 8 קמ").search.radiusKm === 8);
check("פנוי סביב X 10 ק\"מ", cmd('פנוי סביב חשמונאים 10 ק"מ').search.radiusKm === 10);
check("סביבי בלי מיקום: צריך מיקום", cmd("סביבי 5").error === "needLocation");
check("סביבי עם מיקום", cmd("סביבי 7", { lat: 31.93, lng: 35.03, label: "" }).search.radiusKm === 7);
check("נקודה מהאפליקציה", cmd("סביב 31.92612,35.02213 5").search.lat === 31.92612);
check("נקודה בלי מילה (רק מהאפליקציה)", cmd("31.92612,35.02213 5")?.search?.mode === "near");
check("רדיוס גדול מדי", /רדיוס/.test(cmd("סביב חשמונאים 80").error || ""));
check("מקום לא מוכר", /לא מצאתי/.test(cmd("סביב בלבלה").error || ""));
check("פקודה רגילה היא לא חיפוש מיקום", cmd("פנוי שמש") === null && cmd("פ שמש ים") === null && cmd("שמש ים 150") === null);
check("פקודה רגילה עדיין מזוהה כחיפוש", isSearchCommand("פנוי שמש"));

// מיקום אחרון
rememberLocation("0500000000", { lat: 31.926, lng: 35.022 });
check("מיקום נשמר עם שם היישוב", lastLocation("0500000000")?.label === "חשמונאים");
check("מיקום ישן לא נחשב", lastLocation("0500000000", Date.now() + 13 * 3600 * 1000) === null);

// נסיעות
const s = cmd("סביב חשמונאים 5").search;
const state = { active: true, searches: [s] };
const yes = ["מוע לבב 150", "מודיעין לירושלים 200\nאבני חושן", "פ ספר 30 / אבני נזר לחזון איש", "חשמונאים לשמש 180", "מכבים לנתבג 120", "ספר ים 90"];
const no = ["שמש ים 150", "בב למוע 150", "ים פנימי 60", "תא בב 80", "אלעד לבב 70"];
for (const t of yes) check(`בתוך הרדיוס: ${t.replace(/\n/g, " / ")}`, matchesAnySearch(t, state).ok, matchesAnySearch(t, state).reason);
for (const t of no) check(`מחוץ לרדיוס: ${t.replace(/\n/g, " / ")}`, !matchesAnySearch(t, state).ok, matchesAnySearch(t, state).reason);
check("כמה נסיעות בהודעה: מספיקה אחת", matchesAnySearch("שמש ים 150\n\nמוע לבב 160", state).ok);
check("הסיבה כוללת מרחק", /ק"מ מחשמונאים/.test(nearVerdict("מוע לבב 150", s).reason));
const wide = cmd("סביב חשמונאים 30").search;
check("רדיוס 30 תופס גם את בית שמש", nearVerdict("שמש ים 150", wide).ok);

console.log(failed ? `❌ ${failed} נכשלו, ${passed} עברו` : `✅ ${passed}/${passed} עברו`);
process.exit(failed ? 1 : 0);

// חיפוש לפי יעד ("יעד ים"): פקודות, ונסיעות שמגיעות / לא מגיעות ליעד. הרצה: node test-destination-search.mjs
import { processDriverCommand, isSearchCommand, rideMatches, matchesAnySearch, parseDestinationCommand } from "./matcher.js";

let failed = 0;
let passed = 0;
const check = (name, ok, info = "") => {
  if (ok) passed++;
  else {
    failed++;
    console.log(`❌ ${name} ${info}`);
  }
};

// פקודות: הנוסח עם המילה "יעד"
for (const [text, city] of [
  ["יעד ים", "ירושלים"], ["פנוי יעד שמש", "בית שמש"], ["פ יעד בב", "בני ברק"], ["יעד לים", "ירושלים"],
  ["ליעד בית שמש", "בית שמש"], ["יעד לוד", "לוד"], ["יעד נתבג", 'נתב"ג'], ["יעד באר שבע", "באר שבע"],
]) {
  const p = processDriverCommand(text);
  check(`פקודה: ${text}`, isSearchCommand(text) && p.mode === "to" && p.destination === city && p.origin === null, JSON.stringify(p));
}

// מה שהיה קודם לא משתנה
const same = [
  ["פנוי שמש", "city_all", "בית שמש"], ["פנוי לשמש", "city_all", "בית שמש"], ["פ שמש ים", "route", "בית שמש"],
  ["שמש פנימי", "internal", "בית שמש"], ["פנוי לוד", "city_all", "לוד"], ["פנוי יעד", "city_all", "יעד"],
];
for (const [text, mode, origin] of same) {
  const p = processDriverCommand(text);
  check(`לא השתנה: ${text}`, p.mode === mode && p.origin === origin, JSON.stringify(p));
}
check("שאלה עם יעד היא לא פקודה", !isSearchCommand("יעד ים?"));
check("יעד + מילה רגילה היא לא פקודה", !isSearchCommand("יעד שלום") && parseDestinationCommand("יעד שלום") === null);
check("משפט רגיל עם המילה יעד", !isSearchCommand("מה היעד של הנסיעה"));

// נסיעות
const toJlm = processDriverCommand("יעד ים");
const toBs = processDriverCommand("יעד שמש");
const yes = (s, ride) => rideMatches(ride, s).ok;
check("שמש ים", yes(toJlm, "שמש ים 120"));
check("ביתר לירושלים", yes(toJlm, "ביתר לירושלים 100"));
check("נתבג ירושלים", yes(toJlm, "נתבג ירושלים 300"));
check("בני ברק - ירושלים", yes(toJlm, "בני ברק - ירושלים 2 נוסעים"));
check("ממשיכה הלאה: שמש ים לגבעז", yes(toJlm, "שמש ים לגבעז 180"));
check("לבית שמש מתל אביב", yes(toBs, "לבית שמש 150 מתל אביב"));
check("מירושלים לבית שמש", yes(toBs, "מירושלים לבית שמש 120"));
check("רמות לבית שמש", yes(toBs, "רמות לבית שמש 150"));
check("לא: יוצאת מהיעד", !yes(toJlm, "ים לבב 250") && !yes(toJlm, "ירושלים\nלנתבג 300"));
check("לא: הכיוון ההפוך", !yes(toJlm, "מירושלים לבית שמש 120"));
check("לא: פנימי ביעד", !yes(toJlm, "פ ים 50\nרמות לגילה") && !yes(toJlm, "גילה לרמות 50") && !yes(toBs, "רמה ד לרמה ב 30"));
check("לא: עיר אחרת", !yes(toBs, "ביתר לירושלים 100"));

// כמה חיפושים במקביל
const state = { active: true, searches: [processDriverCommand("פנוי שמש פנימי"), toJlm] };
check("במקביל לחיפוש אחר", matchesAnySearch("ביתר לירושלים 100", state).matchedSearch?.mode === "to");

console.log(`\n${failed ? "❌" : "✅"} ${passed} עברו, ${failed} נכשלו`);
process.exit(failed ? 1 : 0);

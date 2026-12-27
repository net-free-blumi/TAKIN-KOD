// חיפוש לפי מיקום: פקודות, ונסיעות שבתוך הרדיוס / מחוצה לו. הרצה: node test-near-search.mjs
import { LIVE_STALE_MS, createLiveWatch, lastLocation, moveLive, nearVerdict, parseNearCommand, rememberLocation } from "./near-search.js";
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

// חיפוש שזז עם הנהג
{
  check("בזמן אמת בלי נקודה: מפנה לאפליקציה", /מהאפליקציה/.test(cmd("סביבי בזמן אמת 5")?.error || ""));
  check("אחרי \"פנוי\" ועם מיקום ישן: לא מתחיל בשקט", Boolean(cmd('פנוי סביבי בזמן אמת 5 ק"מ', { lat: 31.7, lng: 35.1 })?.error));
  let live = cmd("סביבי בזמן אמת 31.82100,35.18600 5").search; // רמות, 5 ק"מ ממרכז ירושלים
  check("מתחיל בירושלים", live.live && live.place === "ירושלים" && live.radiusKm === 5, JSON.stringify(live));
  const name = live.origin;
  let t = live.locatedAt;
  const ok = (text) => matchesAnySearch(text, { active: true, searches: [live] }).ok;
  const drive = (minutes, lat, lng, accuracy = 20) => {
    t += minutes * 60000;
    const moved = moveLive(live, { lat, lng, accuracy, at: t });
    if (moved.search) live = moved.search;
    return moved.reason || live.place;
  };
  const verdict = (text) => nearVerdict(text, live, t).ok;
  check("ירושלים בלי רחוב מגיעה גם רחוק מהמרכז", ok("ים שמש 200"));
  check("ביתר עוד לא", !ok("ביתר בב 150"));

  check("נסיעה לביתר", drive(35, 31.6975, 35.1165) === "ביתר עילית", live.place);
  check("בביתר: ביתר כן, ירושלים כבר לא", verdict("ביתר בב 150") && !verdict("ים שמש 200"));
  check("אנטנה רחוקה לא מזיזה", drive(1, 31.76, 35.2, 3000) === "accuracy" && live.place === "ביתר עילית");
  check("קפיצת GPS לביירות לא מזיזה", drive(1, 33.82, 35.49) === "jump" && live.place === "ביתר עילית");
  check("מיקום ישן שהגיע באיחור לא מחזיר אחורה", moveLive(live, { lat: 31.8, lng: 35.2, at: live.locatedAt - 1000 }).reason === "old");
  check("עומד במקום: המיקום נשאר עדכני", drive(2, 31.6975, 35.1165) === "ביתר עילית" && live.locatedAt === t);

  // בדרך, כל 2 דקות, עד בני ברק
  const from = [31.6975, 35.1165];
  const to = [32.0845, 34.8341];
  let refused = 0;
  for (let i = 1; i <= 30; i++) if (["jump", "accuracy", "old"].includes(drive(2, from[0] + ((to[0] - from[0]) * i) / 30, from[1] + ((to[1] - from[1]) * i) / 30))) refused++;
  check("כל המיקומים בדרך התקבלו", refused === 0, String(refused));
  check("בבני ברק: בני ברק כן, ביתר כבר לא", live.place === "בני ברק" && verdict("בב ים 200") && !verdict("ביתר בב 150"), live.place);
  check("השם קבוע כל הדרך (לא חיפוש חדש)", live.origin === name);

  const watch = createLiveWatch();
  const state = { 972500000002: { active: true, searches: [live] } };
  check("מיקום עדכני: אין הודעה", watch(state, t + 60000).length === 0);
  check("בלי מיקום: לא שולחים מהעיר הקודמת", !nearVerdict("בב ים 200", live, t + LIVE_STALE_MS + 1).ok);
  check("בלי מיקום: הודעה אחת", watch(state, t + LIVE_STALE_MS + 1).length === 1 && watch(state, t + LIVE_STALE_MS + 60001).length === 0);
  t += LIVE_STALE_MS;
  drive(1, 32.0845, 34.8341);
  check("המיקום חזר: הנסיעות חוזרות", verdict("בב ים 200") && watch({ 972500000002: { active: true, searches: [live] } }, t).length === 0);
}

console.log(failed ? `❌ ${failed} נכשלו, ${passed} עברו` : `✅ ${passed}/${passed} עברו`);
process.exit(failed ? 1 : 0);

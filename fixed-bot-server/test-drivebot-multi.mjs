// הודעת דרייבוט עם כמה נסיעות: כל נסיעה בנפרד, עם קוד התפיסה שלה, ובלי בלוק הפרסומת
import { extractDriveBotInfo } from "./geo-helper.js";
import { matchesAnySearch, processDriverCommand } from "./matcher.js";

const msg = `*ים שמש 150*
*דובר שלום*
*ווצאפ* ☚ wa.me/972552732722?text=ת+499155439+gd66wp
*טלגרם* ☚ t.me/prod_drivebot?start=t-499155439-gd66wp
‎‎נסיעות
━━━━━━━━━━━━━━━━━
*ספיישללל*
*פנימי פת 80 שח*
*דר' פון לסלנט*
בקישור ☚ t.me/prod_drivebot?start=t-950356803-0pen3d
━━━━━━━━━━━━━━━━━
*שקית*
*פ פת 100 שח*
*ההגנה לסלנט*
בקישור ☚ t.me/prod_drivebot?start=t-053423376-0pen3d
━━━━━━━━━━━━━━━━━
*שדה בב 180 מיניק*
*זמן בחוץ*
בקישור ☚ t.me/prod_drivebot?start=t-938131426-0pen3d

━━━━━━━━━━━━━━
⚠️ | *התחברו עכשיו לפלטפורמות החדשות של דרייבוט!*
‎🔴 | *הטלגרם האדום*
https://api.drivebot.co.il/api/apps/teledrivebot/latest`;

// splitDriveBotRides מוגדרת ב-index.js (שמפעיל את הבוט) - מעתיקים את אותה לוגיקה לבדיקה
const src = (await import("node:fs")).readFileSync(new URL("./index.js", import.meta.url), "utf8");
const fnSrc = src.slice(src.indexOf("const PROMO_BLOCK_RE"), src.indexOf("// ניקוי ספאם, פרסומות דרייבוט"));
const splitDriveBotRides = new Function(fnSrc.replace("export function", "function") + "; return splitDriveBotRides;")();

let bad = 0;
const check = (c, l) => { if (!c) { bad++; console.log("❌", l); } else console.log("✅", l); };
const rides = splitDriveBotRides(msg);
check(rides.length === 4, `4 נסיעות נפרדות (קיבלתי ${rides.length}), בלי בלוק הפרסומת`);
check(extractDriveBotInfo(rides[0]).drivebotCommand === "ת 499155439 gd66wp", "נסיעה 1: קוד מקישור הוואטסאפ");
check(extractDriveBotInfo(rides[2]).drivebotCommand === null && /start=t-053423376-0pen3d$/.test(extractDriveBotInfo(rides[2]).drivebotUrl), "נסיעה 3 (רק טלגרם): בלי פקודה מומצאת, הקישור המקורי נשמר");
const pt = processDriverCommand("פנוי פתח תקווה");
check(matchesAnySearch(rides[2], { active: true, searches: [pt] }, "x").ok, "פת 100 מגיעה למי שמחפש פתח תקווה");
check(!matchesAnySearch(rides[0], { active: true, searches: [pt] }, "x").ok, "ים שמש לא מגיעה למי שמחפש פתח תקווה");
check(splitDriveBotRides("פנימי שמש 50\nרמה ד").length === 1, "הודעה רגילה לא מפוצלת");
console.log(bad ? `❌ ${bad} נכשלו` : "✅ כל בדיקות הודעת דרייבוט מרובת נסיעות עברו");
process.exit(bad ? 1 : 0);

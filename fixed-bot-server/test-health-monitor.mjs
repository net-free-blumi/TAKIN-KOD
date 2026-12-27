// התראת עומס חריג / ניתוק ארוך לקבוצת התיקונים: רק כשבאמת חריג, ולא יותר מפעם ב-6 שעות
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHealthMonitor, classifySample } from "./health-monitor.js";

let bad = 0;
const check = (cond, label, extra = "") => { if (!cond) { bad++; console.log("❌", label, extra); } else console.log("✅", label); };

let t = 1_000_000;
const sent = [];
let next = { cpuPct: 10, lagMs: 5, rssMB: 300, freeMemMB: 4000, load1: 0.1 };
let conns = { main: { connected: true, paired: true }, drivers: [{ phone: "972500000001", connected: true, paired: true }] };
const mon = createHealthMonitor({
  send: async (text) => { sent.push(text); return true; },
  getConnections: () => conns,
  now: () => t,
  sampler: () => ({ at: t, ...next }),
});
const run = async (n, stepMs = 30000) => { for (let i = 0; i < n; i++) { t += stepMs; await mon.tick(); } };

check(classifySample({ cpuPct: 95, lagMs: 0, rssMB: 1, freeMemMB: 5000 }).length === 1, "מעבד 95% נחשב חריג");
check(classifySample({ cpuPct: 50, lagMs: 20, rssMB: 300, freeMemMB: 4000 }).length === 0, "מצב רגיל אינו חריג");

await run(40);
check(sent.length === 0, "שעה של עומס רגיל - אין הודעה");

// קפיצה של 2 דקות - לא מתריע
next = { ...next, cpuPct: 99 };
await run(4);
next = { ...next, cpuPct: 10 };
await run(20);
check(sent.length === 0, "קפיצה רגעית של 2 דקות - אין הודעה");

// 12 דקות רצופות של עומס
next = { ...next, cpuPct: 98, lagMs: 1500 };
await run(24);
check(sent.length === 1 && sent[0].includes("עמוס"), "עומס רצוף של 10 דקות - הודעה אחת לקבוצת התיקונים");
await run(60);
check(sent.length === 1, "עומס ממשיך - לא נשלחת הודעה נוספת (המתנה של 6 שעות)");

next = { ...next, cpuPct: 10, lagMs: 5 };
await run(25);
check(sent.length === 2 && sent[1].includes("חזר לתקין"), "כשחוזר לתקין - הודעת 'חזר לתקין' אחת");

// ניתוק נהג: 20 דקות - כלום, חצי שעה - התראה אחת, חזרה יציבה - הודעה
const D1 = { phone: "972500000001", connected: false, paired: true, status: "disconnected" };
conns = { ...conns, drivers: [D1] };
await run(40);
check(sent.length === 2, "נהג מנותק 20 דקות - עדיין אין הודעה (שומר החיבורים מטפל)");
await run(24);
check(sent.length === 3 && sent[2].includes("972500000001"), "נהג מנותק חצי שעה - הודעה לקבוצת התיקונים");
await run(120 * 10);
check(sent.length === 3, "עוד 10 שעות של ניתוק - בלי הודעה נוספת");
conns = { ...conns, drivers: [{ ...D1, connected: true }] };
await run(2);
check(sent.length === 3, "חזר לדקה - עוד לא מודיעים");
await run(8);
check(sent.length === 4 && sent[3].includes("חזר להיות מחובר"), "הנהג חזר ויציב - הודעת חזרה אחת");

// נהג שלא מקושר (הסיר את עצמו) לא מתריע
conns = { ...conns, drivers: [{ phone: "972500000002", connected: false, paired: false }] };
await run(80);
check(sent.length === 4, "נהג שאינו מקושר - אין התראות");

// ניתוקים קצרים שחוזרים לבד - שקט
for (let i = 0; i < 10; i++) {
  conns = { main: { connected: false, paired: true, status: "connecting" }, drivers: [] };
  await run(10);
  conns = { main: { connected: true, paired: true }, drivers: [] };
  await run(10);
}
check(sent.length === 4, "ניתוקים של 5 דקות שחוזרים לבד - אין הודעות");

// הבוט הראשי נותק מהטלפון: ההתראה אומרת לחבר מחדש, ולא שהוא מנסה לבד
conns = { main: { connected: false, paired: true, status: "logged_out" }, drivers: [] };
await run(64);
check(sent.length === 5 && sent[4].includes("לחבר אותו מחדש מהאתר") && !sent[4].includes("ממשיך לנסות") && sent[4].includes("האפליקציה ממשיכה לעבוד"), "בוט ראשי שנותק מהטלפון - התראה ברורה");
await run(120 * 24);
check(sent.length === 6 && /יום/.test(sent[5]), "יום שלם של ניתוק - תזכורת אחת");

// שליחה שנכשלת, הבהובים, הפעלה מחדש, כמה חיבורים יחד
{
  const stateFile = path.join(os.tmpdir(), `health-${process.pid}.json`);
  let tt = 9_000_000;
  let ok = false;
  let tries = 0;
  let got = [];
  let c = { main: { connected: false, paired: false, status: "qr_expired" }, drivers: [] };
  const make = () => createHealthMonitor({
    send: async (x) => { tries++; if (ok) got.push(x); return ok; },
    getConnections: () => c, now: () => tt, stateFile, disk: () => null,
    sampler: () => ({ at: tt, cpuPct: 5, lagMs: 1, rssMB: 300, freeMemMB: 4000, load1: 0.1 }),
  });
  let m = make();
  const go = async (n) => { for (let i = 0; i < n; i++) { tt += 30000; await m.tick(); } };
  await go(82);
  check(tries >= 2 && tries <= 3 && got.length === 0, "שליחה נכשלה - מנסים שוב כל 5 דקות", String(tries));
  ok = true;
  await go(12);
  check(got.length === 1 && got[0].includes("הבוט הראשי"), "השליחה הצליחה בניסיון הבא, גם כשהקישור של הבוט נמחק - הודעה אחת");
  m = make();
  await go(100);
  check(got.length === 1, "הפעלה מחדש באמצע ניתוק - לא מודיעים שוב");
  c = { main: { connected: true, paired: true }, drivers: [] };
  await go(10);
  check(got.length === 2 && got[1].includes("חזר"), "חזרה אחרי הפעלה מחדש - הודעה אחת");

  // מהבהב: דקה מחובר, 9 דקות מנותק
  got = [];
  for (let i = 0; i < 5; i++) {
    c = { ...c, main: { connected: false, paired: true, status: "connecting" } };
    await go(18);
    c = { ...c, main: { connected: true, paired: true } };
    await go(2);
  }
  check(got.length === 1, "חיבור שמהבהב ולא מתייצב - הודעה אחת", String(got.length));
  await go(10);

  got = [];
  c = { main: { connected: true, paired: true }, drivers: [1, 2, 3].map((n) => ({ phone: `97250000000${n}`, connected: false, paired: true })) };
  await go(70);
  check(got.length === 1 && got[0].split("⚠️").length === 4, "שלושה נהגים שנפלו יחד - הודעה אחת");
  fs.rmSync(stateFile, { force: true });
}

check(mon.snapshot().last && typeof mon.snapshot().last.cpuPct === "number", "תמונת מצב זמינה לאתר");

// דיסק: תקין - שקט; מקומות קבצים נגמרים - התראה אחת
{
  let d = { freeGB: 30, totalGB: 44, freeInodesPct: 70, usedInodes: 1_500_000, totalInodes: 6_000_000 };
  const diskSent = [];
  let tt = 5_000_000;
  const m2 = createHealthMonitor({
    send: async (x) => { diskSent.push(x); return true; },
    now: () => tt,
    sampler: () => ({ at: tt, cpuPct: 5, lagMs: 1, rssMB: 300, freeMemMB: 4000, load1: 0.1 }),
    disk: () => d,
  });
  for (let i = 0; i < 30; i++) { tt += 30000; await m2.tick(); }
  check(diskSent.length === 0, "דיסק תקין - אין הודעה");
  d = { ...d, freeInodesPct: 10 };
  for (let i = 0; i < 30; i++) { tt += 30000; await m2.tick(); }
  check(diskSent.length === 1 && diskSent[0].includes("הדיסק"), "מקומות קבצים מתחת ל-15% - הודעה אחת");
  check(m2.snapshot().disk?.freeInodesPct === 10, "מצב הדיסק מופיע בתמונת המצב");
}

console.log(bad ? `❌ ${bad} בדיקות נכשלו` : "✅ כל בדיקות ניטור העומס עברו");
process.exit(bad ? 1 : 0);

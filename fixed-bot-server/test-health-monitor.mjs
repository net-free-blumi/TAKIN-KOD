// התראת עומס חריג / ניתוק ארוך לקבוצת התיקונים: רק כשבאמת חריג, ולא יותר מפעם ב-6 שעות
import { createHealthMonitor, classifySample } from "./health-monitor.js";

let bad = 0;
const check = (cond, label) => { if (!cond) { bad++; console.log("❌", label); } else console.log("✅", label); };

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

// ניתוק נהג: 10 דקות - כלום, 16 דקות - התראה, חזרה - הודעה
conns = { ...conns, drivers: [{ phone: "972500000001", connected: false, paired: true, status: "disconnected" }] };
await run(20);
check(sent.length === 2, "נהג מנותק 10 דקות - עדיין אין הודעה (שומר החיבורים מטפל)");
await run(14);
check(sent.length === 3 && sent[2].includes("972500000001"), "נהג מנותק 15+ דקות - הודעה לקבוצת התיקונים");
conns = { ...conns, drivers: [{ phone: "972500000001", connected: true, paired: true }] };
await run(1);
check(sent.length === 4 && sent[3].includes("התחבר מחדש"), "הנהג חזר - הודעת חזרה");

// נהג שלא מקושר (הסיר את עצמו) לא מתריע
conns = { ...conns, drivers: [{ phone: "972500000002", connected: false, paired: false }] };
await run(40);
check(sent.length === 4, "נהג שאינו מקושר - אין התראות");

// הבוט הראשי נותק מהטלפון: ההתראה אומרת לחבר מחדש, ולא שהוא מנסה לבד
conns = { main: { connected: false, paired: true, status: "logged_out" }, drivers: [] };
await run(34);
check(sent.length === 5 && sent[4].includes("לחבר אותו מחדש מהאתר") && !sent[4].includes("ממשיך לנסות"), "בוט ראשי שנותק מהטלפון - התראה ברורה");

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

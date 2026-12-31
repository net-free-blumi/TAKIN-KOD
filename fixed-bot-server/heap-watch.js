// אבחון זמני: מי מחזיק את הזיכרון של הבוט.
//
// 31.12.2026: הבוט הגיע ל-1.9GB זיכרון חי (שהניקוי לא מצליח לפנות) תוך כ-20 דקות מהפעלה, ונפל.
// כאן רצה דגימה של V8 (דגימה אחת לכל 1MB שמוקצה), ובכמה נקודות זמן נכתב ללוג איזה קוד הקצה את מה שעדיין בזיכרון.
// נרשמים רק שמות פונקציות, שמות קבצים וגדלים. שום תוכן, מספר או הודעה. הדגימה נעצרת לבד אחרי הדוח האחרון.
import { Session } from "node:inspector";
import path from "node:path";

const REPORT_AT_MIN = [1, 3, 6, 12, 20];
const TOP = 12;
const mb = (n) => Math.round(n / 1024 / 1024);

// העץ של V8 -> רשימה לפי נתיב קריאה: [{ size, path }], מהגדול לקטן
export function topAllocations(head, limit = TOP) {
  const rows = [];
  const walk = (node, trail) => {
    const f = node.callFrame || {};
    const file = String(f.url || "").split(/[\\/]/).slice(-1)[0];
    const here = file ? [`${f.functionName || "?"}@${file}:${(f.lineNumber ?? 0) + 1}`, ...trail] : f.functionName && !f.functionName.startsWith("(") ? [f.functionName, ...trail] : trail;
    if (node.selfSize > 0) rows.push({ size: node.selfSize, path: here.slice(0, 6).join(" < ") || "(ללא קוד)" });
    for (const child of node.children || []) walk(child, here);
  };
  walk(head, []);
  const merged = new Map();
  for (const r of rows) merged.set(r.path, (merged.get(r.path) || 0) + r.size);
  return [...merged].map(([p, size]) => ({ path: p, size })).sort((a, b) => b.size - a.size).slice(0, limit);
}

export function startHeapWatch({ reportAtMin = REPORT_AT_MIN, unitMs = 60000, log = console.log } = {}) {
  let session;
  try {
    session = new Session();
    session.connect();
    session.post("HeapProfiler.startSampling", { samplingInterval: 1024 * 1024 });
  } catch (e) {
    log(`🧠 [זיכרון] האבחון לא התחיל: ${e.message}`);
    return () => {};
  }
  const stop = () => {
    timers.forEach(clearTimeout);
    if (!session) return;
    try { session.post("HeapProfiler.stopSampling"); session.disconnect(); } catch (e) {}
    session = null;
  };
  const report = (min, last) => {
    if (!session) return;
    try {
      session.post("HeapProfiler.getSamplingProfile", (err, res) => {
        if (err) return log(`🧠 [זיכרון] דגימה נכשלה: ${err.message}`);
        const m = process.memoryUsage();
        log(`🧠 [זיכרון] ${min} דקות מההפעלה | heap ${mb(m.heapUsed)}MB | חיצוני ${mb(m.external)}MB | RSS ${mb(m.rss)}MB`);
        for (const r of topAllocations(res.profile.head)) log(`🧠   ${mb(r.size)}MB ${r.path}`);
      });
    } catch (e) {
      log(`🧠 [זיכרון] דגימה נכשלה: ${e.message}`);
    }
    if (last) stop();
  };
  const timers = reportAtMin.map((min, i) => setTimeout(() => report(min, i === reportAtMin.length - 1), min * unitMs));
  timers.forEach((t) => t.unref?.());
  return stop;
}

// health-monitor.js - ניטור עומס השרת וחיבורי וואטסאפ, והתראה לקבוצת התיקונים רק כשמשהו חריג באמת
//
// כל 30 שניות נלקחת דגימה: מעבד (של הבוט), עיכוב בלולאת האירועים (= הבוט "תקוע"), זיכרון.
// התראה נשלחת רק אם רוב הדגימות ב-10 הדקות האחרונות חריגות (קפיצה רגעית לא מתריעה),
// ולא יותר מפעם ב-6 שעות לכל סוג. כשהמצב חוזר לתקין נשלחת הודעה קצרה אחת.
// בנוסף: בוט ראשי או נהג מקושר שמנותקים חצי שעה (למרות שומר החיבורים) - התראה אחת לכל ניתוק,
// תזכורת אחת אחרי יום אם זה נמשך (מקסימום 2 הודעות לכל ניתוק), והודעה אחת כשחזר. נשמר בקובץ, כדי שהפעלה מחדש לא תאפס את הזמן ולא תשלח שוב.

import os from "node:os";
import { statfsSync, readFileSync, writeFileSync } from "node:fs";
import { monitorEventLoopDelay } from "node:perf_hooks";

export const LIMITS = {
  cpuPct: 90,            // אחוז ליבה אחת שהבוט צורך
  lagMs: 1000,           // עיכוב לולאת אירועים (p99) - מעל שנייה = הודעות מתעכבות
  freeMemMB: 250,        // זיכרון פנוי בשרת
  rssMB: 2500,           // זיכרון של הבוט עצמו
};
export const WINDOW_MS = 10 * 60 * 1000;
export const BAD_RATIO = 0.8;
export const COOLDOWN_MS = 6 * 60 * 60 * 1000;
export const DISCONNECT_ALERT_MS = 30 * 60 * 1000;
export const DISCONNECT_REMIND_MS = 24 * 60 * 60 * 1000;
export const MAX_DISCONNECT_ALERTS = 2;      // התראה + תזכורת אחת לכל ניתוק, לא יותר
export const STABLE_MS = 3 * 60 * 1000;      // חיבור נחשב חזרה רק אחרי 3 דקות יציבות (שלא יתאפס בכל הבהוב)
export const SEND_RETRY_MS = 5 * 60 * 1000;  // התראה שלא הצליחה להישלח: ניסיון נוסף
// דיסק: כל נהג צובר עשרות אלפי קבצי מפתחות קטנים של וואטסאפ (אחד לכל איש קשר/חבר קבוצה).
// מה שייגמר קודם הוא "מקומות הקבצים" (inodes) ולא הגיגה - לכן בודקים את שניהם
export const DISK_LIMITS = { freeGB: 3, freeInodesPct: 15 };
export function diskUsage(dir = process.cwd(), statfs = statfsSync) {
  try {
    const st = statfs(dir);
    return {
      freeGB: +((st.bavail * st.bsize) / 1073741824).toFixed(1),
      totalGB: +((st.blocks * st.bsize) / 1073741824).toFixed(1),
      freeInodesPct: st.files ? Math.round((st.ffree / st.files) * 100) : 100,
      usedInodes: st.files - st.ffree,
      totalInodes: st.files,
    };
  } catch (e) {
    return null;
  }
}
const HISTORY_MS = 60 * 60 * 1000;

// זיכרון שבאמת פנוי (כולל מטמון שהמערכת משחררת לבד)
function availableMemMB() {
  try {
    const m = readFileSync("/proc/meminfo", "utf8").match(/MemAvailable:\s+(\d+)\s+kB/);
    if (m) return Number(m[1]) / 1024;
  } catch (e) {}
  return os.freemem() / 1048576;
}

export function classifySample(s, limits = LIMITS) {
  const why = [];
  if (s.cpuPct >= limits.cpuPct) why.push(`מעבד ${Math.round(s.cpuPct)}%`);
  if (s.lagMs >= limits.lagMs) why.push(`עיכוב ${Math.round(s.lagMs)}ms`);
  if (s.freeMemMB <= limits.freeMemMB) why.push(`זיכרון פנוי ${Math.round(s.freeMemMB)}MB`);
  if (s.rssMB >= limits.rssMB) why.push(`זיכרון הבוט ${Math.round(s.rssMB)}MB`);
  return why;
}

export function durationText(ms) {
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins} דקות`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return hours === 1 ? "שעה" : hours === 2 ? "שעתיים" : `${hours} שעות`;
  const days = Math.round(hours / 24);
  return days === 1 ? "יום" : days === 2 ? "יומיים" : `${days} ימים`;
}

function avg(list, key) {
  return list.length ? list.reduce((n, x) => n + (x[key] || 0), 0) / list.length : 0;
}

// send(text) -> Promise<boolean>; getConnections() -> { main: {connected, paired}, drivers: [{phone, connected, paired, status}] }
export function createHealthMonitor({ send, getConnections = () => null, onAbnormal = () => {}, now = () => Date.now(), sampler = null, disk = () => diskUsage(), stateFile = null } = {}) {
  const samples = [];
  const lastAlertAt = new Map(); // סוג -> זמן
  const alerting = new Set();    // סוגים שכרגע במצב התראה (לשליחת "חזר לתקין")
  const down = new Map();        // main / phone -> { since, alertedAt, triedAt, noted, upAt }

  if (stateFile) {
    try {
      for (const [key, d] of Object.entries(JSON.parse(readFileSync(stateFile, "utf8")))) {
        if (Number.isFinite(d?.since)) down.set(key, { since: d.since, alertedAt: Number(d.alertedAt) || 0, count: Number(d.count) || (d.alertedAt ? 1 : 0), noted: Boolean(d.noted) });
      }
    } catch (e) {} // אין קובץ עדיין
  }
  let savedState = "";
  function saveState() {
    if (!stateFile) return;
    const text = JSON.stringify(Object.fromEntries([...down].map(([k, d]) => [k, { since: d.since, alertedAt: d.alertedAt || 0, count: d.count || 0, noted: Boolean(d.noted) }])));
    if (text === savedState) return;
    try { writeFileSync(stateFile, text, "utf8"); savedState = text; } catch (e) {}
  }

  let lag = null;
  try { lag = monitorEventLoopDelay({ resolution: 20 }); lag.enable(); } catch (e) {}
  let lastCpu = process.cpuUsage();
  let lastAt = now();

  function realSample() {
    const t = now();
    const cpu = process.cpuUsage(lastCpu);
    const elapsedMs = Math.max(1, t - lastAt);
    lastCpu = process.cpuUsage();
    lastAt = t;
    const lagMs = lag ? lag.percentile(99) / 1e6 : 0;
    lag?.reset();
    return {
      at: t,
      cpuPct: ((cpu.user + cpu.system) / 1000 / elapsedMs) * 100,
      lagMs,
      rssMB: process.memoryUsage().rss / 1048576,
      freeMemMB: availableMemMB(),
      load1: os.loadavg()[0],
    };
  }

  async function alertOnce(kind, text) {
    const t = now();
    if (lastAlertAt.has(kind) && t - lastAlertAt.get(kind) < COOLDOWN_MS) return false;
    lastAlertAt.set(kind, t);
    alerting.add(kind);
    try { onAbnormal(kind, text); } catch (e) {}
    try { return Boolean(await send(text)); } catch (e) { return false; }
  }

  async function recovered(kind, text) {
    if (!alerting.has(kind)) return false;
    alerting.delete(kind);
    try { return Boolean(await send(text)); } catch (e) { return false; }
  }

  function connectionsLine() {
    const c = getConnections();
    if (!c) return "";
    const drivers = c.drivers || [];
    const on = drivers.filter((d) => d.connected).length;
    return `\n📱 בוט ראשי: ${c.main?.connected ? "מחובר" : "מנותק"} | נהגים מחוברים: ${on}/${drivers.length}`;
  }

  async function checkLoad() {
    const t = now();
    const recent = samples.filter((s) => t - s.at <= WINDOW_MS);
    // צריך כמעט 10 דקות של נתונים לפני שמחליטים
    if (recent.length < 15) return null;
    const bad = recent.filter((s) => classifySample(s).length);
    const ratio = bad.length / recent.length;
    if (ratio >= BAD_RATIO) {
      const text =
        `🚨 *השרת עמוס בצורה חריגה* (${Math.round(ratio * 100)}% מהזמן ב-10 הדקות האחרונות)\n\n` +
        `🧠 מעבד ממוצע: ${Math.round(avg(recent, "cpuPct"))}% מליבה\n` +
        `⏱️ עיכוב ממוצע בעיבוד הודעות: ${Math.round(avg(recent, "lagMs"))}ms\n` +
        `💾 זיכרון הבוט: ${Math.round(avg(recent, "rssMB"))}MB | פנוי בשרת: ${Math.round(avg(recent, "freeMemMB"))}MB\n` +
        `📈 עומס מערכת: ${avg(recent, "load1").toFixed(2)} (ליבות: ${os.cpus()?.length || 1})` +
        connectionsLine() +
        `\n\nאם זה חוזר על עצמו: כנראה הגיע הזמן לשרת חזק יותר (עוד ליבה/זיכרון).\nהתראה הבאה מסוג זה לא לפני 6 שעות.`;
      await alertOnce("load", text);
      return "alert";
    }
    if (ratio < 0.2 && alerting.has("load")) {
      await recovered("load", `✅ עומס השרת חזר לתקין (מעבד ${Math.round(avg(recent, "cpuPct"))}%, עיכוב ${Math.round(avg(recent, "lagMs"))}ms)`);
      return "recovered";
    }
    return null;
  }

  async function checkConnections() {
    const c = getConnections();
    if (!c) return;
    const t = now();
    const entries = [];
    // הבוט הראשי אמור להיות מחובר תמיד, גם אם הקישור שלו נמחק באמצע חיבור מחדש
    if (c.main) entries.push({ key: "main", name: "הבוט הראשי", connected: c.main.connected, needsLink: c.main.status === "logged_out" || !c.main.paired });
    for (const d of c.drivers || []) if (d.paired) entries.push({ key: d.phone, name: `נהג ${d.phone}`, connected: d.connected, needsLink: d.status === "logged_out" });

    const due = [];
    const back = [];
    for (const e of entries) {
      const d = down.get(e.key);
      if (e.connected) {
        if (!d) continue;
        d.upAt ??= t;
        if (t - d.upAt < STABLE_MS) continue;
        down.delete(e.key);
        if (d.alertedAt) back.push(e);
        continue;
      }
      if (!d) { down.set(e.key, { since: t, alertedAt: 0 }); continue; }
      delete d.upAt;
      if (t - d.since < DISCONNECT_ALERT_MS) continue;
      if ((d.count || 0) >= MAX_DISCONNECT_ALERTS) continue; // מקסימום התראה ותזכורת אחת, אחר כך שקט
      if (d.alertedAt && t - d.alertedAt < DISCONNECT_REMIND_MS) continue;
      if (d.triedAt && t - d.triedAt < SEND_RETRY_MS) continue;
      due.push({ ...e, d });
    }

    // כמה חיבורים שנפלו יחד = הודעה אחת
    if (due.length) {
      const lines = due.map((e) =>
        `⚠️ *${e.name} מנותק מוואטסאפ כבר ${durationText(t - e.d.since)}*\n` +
        (e.needsLink ? "🔑 לא יחזור לבד - צריך לחבר אותו מחדש מהאתר." : "השרת ממשיך לנסות לחבר אותו לבד.") +
        (e.key === "main" ? "\n🚖 האפליקציה ממשיכה לעבוד. לא עובדים רק התפריטים והתשובות של הבוט בוואטסאפ." : ""));
      const text = lines.join("\n\n") + connectionsLine();
      for (const e of due) {
        e.d.triedAt = t;
        if (e.d.noted) continue;
        e.d.noted = true;
        try { onAbnormal(`down:${e.key}`, text); } catch (err) {}
      }
      let ok = false;
      try { ok = Boolean(await send(text)); } catch (err) {}
      // רק התראה שבאמת נשלחה נחשבת. אחרת מנסים שוב
      if (ok) for (const e of due) { e.d.alertedAt = t; e.d.count = (e.d.count || 0) + 1; }
    }
    if (back.length) {
      try { await send(back.map((e) => `✅ ${e.name} חזר להיות מחובר לוואטסאפ`).join("\n")); } catch (err) {}
    }
    saveState();
  }

  let lastDiskCheck = 0;
  async function checkDisk() {
    const t = now();
    if (t - lastDiskCheck < 10 * 60 * 1000) return; // מספיק פעם ב-10 דקות
    lastDiskCheck = t;
    const d = disk();
    if (!d) return;
    const low = d.freeGB <= DISK_LIMITS.freeGB || d.freeInodesPct <= DISK_LIMITS.freeInodesPct;
    if (low) {
      await alertOnce(
        "disk",
        `💽 *הדיסק בשרת מתמלא*
` +
          `מקום פנוי: ${d.freeGB}GB מתוך ${d.totalGB}GB
` +
          `מקומות לקבצים פנויים: ${d.freeInodesPct}% (${d.usedInodes.toLocaleString("en")} בשימוש)

` +
          `רוב הקבצים הם מפתחות וואטסאפ של הנהגים (תיקיית auth). כדאי להגדיל דיסק או לנקות ארכיון ישן (auth/_archive).`
      );
    } else if (alerting.has("disk") && d.freeGB > DISK_LIMITS.freeGB * 1.5 && d.freeInodesPct > DISK_LIMITS.freeInodesPct + 5) {
      await recovered("disk", `✅ הדיסק בשרת חזר למצב תקין (${d.freeGB}GB פנויים)`);
    }
  }

  async function tick() {
    const s = sampler ? sampler() : realSample();
    samples.push(s);
    while (samples.length && now() - samples[0].at > HISTORY_MS) samples.shift();
    await checkLoad();
    await checkConnections();
    await checkDisk();
    return s;
  }

  let timer = null;
  return {
    tick,
    start(intervalMs = 30000) {
      if (timer) return;
      timer = setInterval(() => { tick().catch(() => {}); }, intervalMs);
      timer.unref?.();
    },
    stop() { if (timer) clearInterval(timer); timer = null; },
    // תמונת מצב לאתר וליומן הבאגים
    snapshot() {
      const last = samples[samples.length - 1] || null;
      const recent = samples.filter((s) => now() - s.at <= WINDOW_MS);
      return {
        last: last && { cpuPct: Math.round(last.cpuPct), lagMs: Math.round(last.lagMs), rssMB: Math.round(last.rssMB), freeMemMB: Math.round(last.freeMemMB), load1: +last.load1.toFixed(2) },
        avg10m: recent.length ? { cpuPct: Math.round(avg(recent, "cpuPct")), lagMs: Math.round(avg(recent, "lagMs")), rssMB: Math.round(avg(recent, "rssMB")) } : null,
        peak1h: samples.length ? { cpuPct: Math.round(Math.max(...samples.map((s) => s.cpuPct))), lagMs: Math.round(Math.max(...samples.map((s) => s.lagMs))) } : null,
        alerting: [...alerting, ...[...down].filter(([, d]) => d.alertedAt).map(([key]) => `down:${key}`)],
        disk: disk(),
      };
    },
    get samples() { return samples; },
  };
}

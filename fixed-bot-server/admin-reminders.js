// תזכורות למנהל בוואטסאפ. נשמרות בקובץ מחוץ לתיקיית הבוט (auto-sync לא נוגע בו).
// מוסיפים עם admin-reminder.mjs (את זה Claude מריץ), והבוט שולח כשמגיע הזמן.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const REMINDERS_PATH = process.env.ADMIN_REMINDERS_PATH || path.join(os.homedir(), "admin-ai", "reminders.json");

export function loadReminders(file = REMINDERS_PATH) {
  try {
    const list = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveReminders(list, file = REMINDERS_PATH) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 1));
  fs.renameSync(tmp, file);
}

// "2026-12-17T08:00" בלי אזור זמן = שעון ישראל
export function parseIsraelTime(text) {
  const s = String(text || "").trim();
  if (!s) return NaN;
  if (/[zZ]$|[+-]\d\d:?\d\d$/.test(s)) return Date.parse(s);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return NaN;
  const [, y, mo, d, h, mi, se] = m.map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi, se || 0);
  // ההפרש בין שעון ישראל ל-UTC באותו רגע (חורף 2, קיץ 3)
  const offsetAt = (t) => {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Jerusalem", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(t)).reduce((o, p) => ({ ...o, [p.type]: Number(p.value) }), {});
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - t;
  };
  return guess - offsetAt(guess - offsetAt(guess));
}

export function formatIsrael(t) {
  return new Date(t).toLocaleString("he-IL", {
    timeZone: "Asia/Jerusalem", weekday: "short", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export function addReminder({ at, text, file = REMINDERS_PATH, now = Date.now() }) {
  const t = typeof at === "number" ? at : parseIsraelTime(at);
  if (!Number.isFinite(t)) throw new Error("זמן לא תקין. צריך בפורמט 2026-12-17T08:00 (שעון ישראל)");
  if (t < now - 60_000) throw new Error("הזמן כבר עבר");
  const body = String(text || "").trim().slice(0, 1000);
  if (!body) throw new Error("אין טקסט לתזכורת");
  const list = loadReminders(file);
  const id = Math.max(0, ...list.map((r) => r.id || 0)) + 1;
  list.push({ id, at: t, text: body });
  list.sort((a, b) => a.at - b.at);
  saveReminders(list, file);
  return { id, at: t, text: body };
}

export function removeReminder(id, file = REMINDERS_PATH) {
  const list = loadReminders(file);
  const left = list.filter((r) => r.id !== Number(id));
  if (left.length === list.length) return false;
  saveReminders(left, file);
  return true;
}

// בודק כל 30 שניות. תזכורת נמחקת רק אחרי שליחה מוצלחת
export function startReminderLoop({ send, file = REMINDERS_PATH, log = console.log, everyMs = 30_000 }) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const due = loadReminders(file).filter((r) => r.at <= Date.now());
      for (const r of due) {
        try {
          await send(`⏰ *תזכורת*\n${r.text}`);
          removeReminder(r.id, file);
        } catch (e) {
          log("⚠️ [תזכורות] שליחה נכשלה, ננסה שוב:", e?.message);
          break;
        }
      }
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, everyMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

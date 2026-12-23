// weekly-admin-summary.js - הסיכום השבועי למנהל, לקבוצת התיקונים בלבד: כמה כל נהג חיפש, קיבל וביקש.
// פונקציות טהורות. index.js אוסף את הנתונים ושולח.
import { israelDate } from "./driver-app-log.js";
import { rangeText } from "./weekly-summary.js";

const MIN = 60 * 1000;
// השרת עלה מחדש באמצע חיפוש: אותו חיפוש שנפתח שוב תוך כמה דקות נספר פעם אחת
const REOPEN_MS = 10 * MIN;
const endOf = (s) => s.endedAt || s.lastSeen || s.startedAt;

export function mergeReopened(sessions = []) {
  const out = [];
  for (const s of [...sessions].sort((a, b) => a.startedAt - b.startedAt)) {
    const last = out.at(-1);
    if (last && last.sig === s.sig && s.startedAt - endOf(last) <= REOPEN_MS) {
      last.endedAt = endOf(s);
      last.rides += s.rides || 0;
    } else out.push({ ...s, endedAt: endOf(s), rides: s.rides || 0 });
  }
  return out;
}

/** drivers: [{ phone, name, rides }] · sessions: החיפושים מ-usage-log · days: ימי השבוע */
export function weeklyAdminStats({ days, sessions = [], drivers = [] }) {
  const inWeek = new Set(days);
  const rows = drivers.map(({ phone, name, rides = [] }) => {
    const list = mergeReopened(sessions.filter((s) => s.phone === phone && inWeek.has(israelDate(s.startedAt))));
    const texts = new Map();
    for (const s of list) for (const x of s.searches || []) if (x.text) texts.set(x.text, (texts.get(x.text) || 0) + 1);
    return {
      name,
      searches: list.length,
      minutes: list.reduce((n, s) => n + (endOf(s) - s.startedAt) / MIN, 0),
      days: new Set(list.map((s) => israelDate(s.startedAt))).size,
      received: list.reduce((n, s) => n + s.rides, 0),
      // גם בקשה שאחר כך נמחקה מהרשימה: הנהג לחץ
      requested: rides.filter((r) => r.requestedAt && inWeek.has(israelDate(r.requestedAt))).length,
      done: rides.filter((r) => !r.manual && r.status === "done" && r.requestedAt && inWeek.has(israelDate(r.requestedAt))).length,
      top: [...texts].sort((a, b) => b[1] - a[1])[0]?.[0] || "",
    };
  });
  const active = rows.filter((r) => r.searches || r.requested).sort((a, b) => b.searches - a.searches || b.requested - a.requested);
  const sum = (key) => active.reduce((n, r) => n + r[key], 0);
  return {
    days,
    active,
    idle: rows.filter((r) => !r.searches && !r.requested).map((r) => r.name),
    total: { searches: sum("searches"), minutes: sum("minutes"), received: sum("received"), requested: sum("requested"), done: sum("done") },
  };
}

const pct = (n, total) => {
  const p = total ? (n / total) * 100 : 0;
  return p > 0 && p < 1 ? "פחות מ-1%" : `${Math.round(p)}%`;
};
const hours = (minutes) => `${Math.round(minutes / 6) / 10} שעות`;
const num = (n) => n.toLocaleString("en-US");
const against = (n, before) => (n === before ? "כמו בשבוע הקודם" : `${n > before ? "⬆️" : "⬇️"} שבוע קודם ${num(before)}`);

export function weeklyAdminText(stats, previous = null) {
  const { active, idle, total } = stats;
  const compare = (key) => (previous?.total.searches ? ` (${against(total[key], previous.total[key])})` : "");
  const lines = [
    "📊 *סיכום שבועי: כל הנהגים*",
    `🗓️ ${rangeText(stats.days)}`,
    "━━━━━━━━━━━━━━",
    `🔎 חיפושים: *${num(total.searches)}*${compare("searches")}`,
    `⏱️ זמן חיפוש: *${hours(total.minutes)}*`,
    `🚖 נסיעות שנשלחו: *${num(total.received)}*${compare("received")}`,
    `✋ נסיעות שביקשו: *${num(total.requested)}*${compare("requested")}`,
    `👥 נהגים פעילים: *${active.length}* מתוך ${active.length + idle.length}`,
  ];
  if (!active.length) lines.push("", "אף נהג לא הפעיל חיפוש השבוע.");
  active.forEach((r, i) => {
    lines.push(
      "",
      `*${i + 1}. ${r.name}*`,
      `🔎 ${r.searches === 1 ? "חיפוש אחד" : `${r.searches} חיפושים`} (${pct(r.searches, total.searches)} מהכול) · ${hours(r.minutes)} · ${r.days === 1 ? "יום אחד" : `${r.days} ימים`}`,
      `🚖 קיבל ${num(r.received)} (${pct(r.received, total.received)}) · ✋ *ביקש ${num(r.requested)}*${r.received && r.requested <= r.received ? ` (${pct(r.requested, r.received)} ממה שקיבל)` : ""}${r.done ? ` · ✅ סימן שביצע ${r.done}` : ""}`,
    );
    if (r.top) lines.push(`📍 הכי הרבה: ${r.top}`);
  });
  if (idle.length) lines.push("", `😴 *לא חיפשו השבוע:* ${idle.join(", ")}`);
  return lines.join("\n");
}

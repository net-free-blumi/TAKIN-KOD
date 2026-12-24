// הסיכום השבועי למנהל (קבוצת התיקונים)
import assert from "node:assert/strict";
import fs from "node:fs";
import { weeklyAdminStats, weeklyAdminText } from "./weekly-admin-summary.js";
import { weekDays } from "./weekly-summary.js";

const sunday = Date.parse("2026-12-20T07:15:00Z");
const days = weekDays(sunday, { previous: true });
assert.deepEqual([days[0], days.at(-1)], ["2026-12-13", "2026-12-19"]);
const at = (s) => Date.parse(s);
const S = (phone, from, to, rides, sig = "a") => ({ phone, sig, startedAt: at(from), lastSeen: at(to), endedAt: at(to), rides, searches: [{ text: "פנוי שמש" }] });
const sessions = [
  S("1", "2026-12-14T10:00:00Z", "2026-12-14T11:00:00Z", 10),
  S("1", "2026-12-14T11:05:00Z", "2026-12-14T12:00:00Z", 5), // השרת עלה מחדש: אותו חיפוש
  S("1", "2026-12-15T10:00:00Z", "2026-12-15T11:00:00Z", 5),
  S("2", "2026-12-16T10:00:00Z", "2026-12-16T10:30:00Z", 4),
  S("2", "2026-12-20T05:00:00Z", "2026-12-20T06:00:00Z", 99), // השבוע החדש
  S("2", "2026-12-12T21:30:00Z", "2026-12-12T21:50:00Z", 7), // מוצ"ש 23:30 בישראל: השבוע הקודם
];
const drivers = [
  { phone: "1", name: "אבי", rides: [
    { status: "done", requestedAt: at("2026-12-14T10:30:00Z") },
    { status: "missed", removed: true, requestedAt: at("2026-12-15T10:30:00Z") },
    { status: "requested", requestedAt: at("2026-12-20T05:30:00Z") },
    { status: "new" },
    { status: "done", manual: true },
  ] },
  { phone: "2", name: "בני", rides: [] },
  { phone: "3", name: "גדי", rides: [] },
];
const stats = weeklyAdminStats({ days, sessions, drivers });
assert.deepEqual(stats.active.map((r) => [r.name, r.searches, r.received, r.requested, r.done]), [["אבי", 2, 20, 2, 1], ["בני", 1, 4, 0, 0]]);
assert.deepEqual(stats.idle, ["גדי"]);
assert.equal(Math.round(stats.total.minutes), 210);
const text = weeklyAdminText(stats, stats);
for (const part of ["13.12–19.12", "2 חיפושים (67% מהכול)", "ביקש 2* (10% ממה שקיבל)", "ביקש 0*", "לא חיפשו השבוע:* גדי", "*2* מתוך 3", "3.5 שעות", "חיפוש אחד (33%", "קיבל 20 (83%)"]) assert.ok(text.includes(part), `${part}\n${text}`);
assert.match(weeklyAdminText(weeklyAdminStats({ days, sessions: [], drivers: [{ phone: "3", name: "גדי" }] })), /אף נהג לא הפעיל/);

// נשלח רק לקבוצת התיקונים
const index = fs.readFileSync(new URL("./index.js", import.meta.url), "utf8");
const block = index.slice(index.indexOf("async function sendWeeklyAdminSummary"), index.indexOf("// סוף הסיכום למנהל"));
assert.deepEqual(block.match(/sendMessage\([^,]+/g), ["sendMessage(BUG_REPORT_GROUP_JID"]);
assert.doesNotMatch(block, /sendCard|sendToDriver|adminJid/);
console.log(text, "\n\n✅ סיכום שבועי למנהל");

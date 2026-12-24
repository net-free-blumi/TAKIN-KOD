// בדיקת חיפושי הנהגים (קריאה בלבד): כמה כל נהג השתמש, האם הגיעו הנסיעות הנכונות, מה אולי פוספס, ואילו כתובות לא זוהו.
//   node tools/analyze-searches.mjs <תיקיית-נתונים> [ימים=14] [תיקיית-פלט]
// תיקיית הנתונים היא עותק מהשרת: usage-log.json, rides-*.json (גם backup/), users.json, ולוגים של pm2.
// הפלט מכיל שמות וטקסטים של נסיעות: לא לשמור אותו בריפו (הריפו ציבורי).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { matchesAnySearch, nonRideReason, normalizeText, extractPrice, findPlaces, stripStationAndLinks } from "../matcher.js";
import { rideAddress, spotsIn } from "../driver-app-address.js";
import { rejectReason } from "../driver-app-filters.js";
import { extractCoreRideText, extractRideTicket, rideFingerprint } from "../dedupe.js";
import { israelDay, searchKind } from "../usage-log.js";

const [dir, daysArg, outArg] = process.argv.slice(2);
if (!dir) throw new Error("צריך תיקיית נתונים");
const DAYS = Number(daysArg) || 14;
const OUT = outArg || path.join(dir, "..", "report");
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
// השרת דוגם חיפושים פעם בדקה: בשוליים של חיפוש אי אפשר לדעת אם הנסיעה הייתה אמורה להגיע
const EDGE = 2 * MIN;
// חיפוש שנפתח שוב מיד עם אותו תוכן (עדכון שרת) הוא אותו חיפוש
const REOPEN = 10 * MIN;
const SNAPSHOT_CAP = 500;

const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const full = path.join(d, f.name);
    if (f.isDirectory()) walk(full);
    else files.push(full);
  }
})(dir);
const byName = (re) => files.filter((f) => re.test(path.basename(f)));
const readText = (f) => (f.endsWith(".gz") ? zlib.gunzipSync(fs.readFileSync(f)) : fs.readFileSync(f)).toString("utf8");
const readJson = (f, fallback) => {
  try {
    return JSON.parse(readText(f));
  } catch (err) {
    console.error(`לא נקרא: ${path.basename(f)} (${err.message})`);
    return fallback;
  }
};
const digits = (s) => String(s || "").replace(/\D/g, "");
const pct = (n, total) => (total ? Math.round((n / total) * 1000) / 10 : 0);

// ---------- נתונים ----------
const usageFile = byName(/^usage-log\.json$/)[0];
if (!usageFile) throw new Error("חסר usage-log.json");
const usage = readJson(usageFile, { sessions: [], daily: {}, apps: {} });
// "עכשיו" = הדגימה האחרונה בעותק, לא שעת ההרצה
const NOW = Math.max(...usage.sessions.map((s) => s.endedAt || s.lastSeen || s.startedAt), ...Object.values(usage.apps || {}).map((a) => a.lastAt || 0));
const SINCE = NOW - DAYS * DAY;

const users = byName(/^users\.json$/)[0] ? readJson(byName(/^users\.json$/)[0], {}) : {};
const adminPhone = digits(users.adminPhone);
const names = new Map((users.approvedUsers || []).map((u) => [digits(u.phone), u.name || "נהג"]));
const nameOf = (p) => names.get(p) || `לא ברשימה …${p.slice(-4)}`;

const drivers = new Map();
for (const f of byName(/^rides-\d+(\.\d{4}-\d{2}-\d{2})?\.json$/)) {
  const phone = path.basename(f).match(/^rides-(\d+)/)[1];
  const data = readJson(f, null);
  if (!data) continue;
  const d = drivers.get(phone) || { rides: new Map(), covered: [], filters: null, daily: {} };
  const list = (data.rides || []).filter((r) => !r.manual);
  // בכל עותק נשמרות רק 500 ההתראות האחרונות: מה שלפניהן לא ידוע, ולא נחשב "פוספס"
  const fresh = list.filter((r) => r.status === "new");
  const end = Math.max(0, ...list.map((r) => r.at));
  d.covered.push([fresh.length >= SNAPSHOT_CAP ? Math.min(...fresh.map((r) => r.at)) : 0, end]);
  const current = !/\d{4}-\d{2}-\d{2}/.test(path.basename(f));
  for (const r of list) if (current || !d.rides.has(r.id)) d.rides.set(r.id, r);
  if (current) Object.assign(d, { filters: data.filters || null, daily: data.daily || {} });
  drivers.set(phone, d);
}

// ---------- 1. שימוש לכל נהג ----------
const minutes = (s) => Math.max(0, (s.endedAt || s.lastSeen || s.startedAt) - s.startedAt) / MIN;
const inWindow = usage.sessions.filter((s) => (s.endedAt || s.lastSeen || s.startedAt) >= SINCE).sort((a, b) => a.startedAt - b.startedAt);
function mergeReopened(list) {
  const out = [];
  for (const s of list) {
    const last = out.at(-1);
    if (last && last.sig === s.sig && s.startedAt - (last.endedAt || last.lastSeen) <= REOPEN) {
      last.endedAt = s.endedAt;
      last.lastSeen = s.lastSeen;
      last.rides += s.rides || 0;
      last.claims += s.claims || 0;
    } else out.push({ ...s, rides: s.rides || 0, claims: s.claims || 0 });
  }
  return out;
}
const phones = new Set([...names.keys(), ...inWindow.map((s) => s.phone), ...drivers.keys()]);
const perDriver = [...phones].map((phone) => {
  const raw = inWindow.filter((s) => s.phone === phone);
  const list = mergeReopened(raw);
  const kinds = {};
  const texts = {};
  for (const s of list) for (const x of s.searches || []) {
    const k = x.kind || searchKind(x);
    kinds[k] = (kinds[k] || 0) + 1;
    texts[x.text] = (texts[x.text] || 0) + 1;
  }
  const app = usage.apps?.[phone];
  const files = drivers.get(phone);
  const own = files ? [...files.rides.values()].filter((r) => r.at >= SINCE) : [];
  const daysSet = new Set(list.map((s) => israelDay(Math.max(s.startedAt, SINCE))));
  const firstDay = israelDay(SINCE);
  return {
    phone, name: nameOf(phone), admin: phone === adminPhone,
    searches: list.length, rawSearches: raw.length,
    hours: Math.round(list.reduce((n, s) => n + minutes(s), 0) / 6) / 10,
    activeDays: daysSet.size,
    rides: list.reduce((n, s) => n + s.rides, 0),
    receivedDaily: files ? Object.entries(files.daily).filter(([d]) => d >= firstDay).reduce((n, [, v]) => n + (v.received || 0), 0) : 0,
    claims: list.reduce((n, s) => n + s.claims, 0),
    requested: own.filter((r) => r.requestedAt >= SINCE).length,
    done: own.filter((r) => r.status === "done").length,
    noRides: list.filter((s) => !s.rides && minutes(s) >= 30).length,
    kinds, topSearches: Object.entries(texts).sort((a, b) => b[1] - a[1]).slice(0, 4),
    app: app ? { version: app.version, lastAt: app.lastAt, days: (app.days || []).filter((d) => d >= firstDay).length } : null,
  };
});
const totals = { searches: 0, rides: 0, hours: 0, claims: 0 };
for (const d of perDriver) for (const k of Object.keys(totals)) totals[k] += d[k];
for (const d of perDriver) Object.assign(d, { sharePct: pct(d.searches, totals.searches), ridesPct: pct(d.rides, totals.rides) });
perDriver.sort((a, b) => b.searches - a.searches || b.rides - a.rides);

const daily = {};
for (const s of inWindow) if (s.startedAt >= SINCE) {
  const day = israelDay(s.startedAt);
  daily[day] ||= { searches: 0, drivers: new Set() };
  daily[day].searches += 1;
  daily[day].drivers.add(s.phone);
}
const perDay = Object.entries(usage.daily || {}).filter(([d]) => d >= israelDay(SINCE)).sort()
  .map(([day, c]) => ({ day, ...c, searches: daily[day]?.searches || 0, drivers: daily[day]?.drivers.size || 0 }));
// שעות בלי אף חיפוש דגום באמצע היום יכולות להעיד על שרת שנפל
const stamps = inWindow.flatMap((s) => [s.startedAt, s.endedAt || s.lastSeen]).filter(Boolean).sort((a, b) => a - b);

// ---------- 2. האם מה שנשלח מתאים לחיפוש ----------
const sessionsOf = new Map();
for (const s of inWindow) sessionsOf.set(s.phone, [...(sessionsOf.get(s.phone) || []), s]);
const sessionAt = (phone, at, edge = 0) => (sessionsOf.get(phone) || []).find((s) => s.startedAt - (edge < 0 ? 2 * MIN : -edge) <= at && at <= (s.endedAt || s.lastSeen || s.startedAt) - edge);
const stateOf = (s) => ({ active: true, searches: (s.searches || []).filter((x) => x.kind !== "near") });
const flat = (t) => String(t || "").replace(/\s*\n\s*/g, " / ").slice(0, 220);

const verify = { checked: 0, ok: 0, nearOnly: 0, noSession: 0, wrong: [], junk: [] };
const pool = [];
for (const [phone, d] of drivers) for (const r of d.rides.values()) {
  if (r.at < SINCE) continue;
  pool.push({ phone, r });
  const reason = nonRideReason(r.text);
  if (reason) verify.junk.push({ name: nameOf(phone), reason, text: flat(r.text) });
  const s = sessionAt(phone, r.at, -1);
  if (!s) {
    verify.noSession += 1;
    continue;
  }
  const st = stateOf(s);
  if (!st.searches.length) {
    verify.nearOnly += 1;
    continue;
  }
  verify.checked += 1;
  const v = matchesAnySearch(r.text, st, r.group || "");
  if (v.ok || st.searches.length < s.searches.length) verify.ok += 1;
  else verify.wrong.push({ name: nameOf(phone), search: s.searches.map((x) => x.text).join(" + "), was: r.matchReason || "", text: flat(r.text) });
}

// ---------- 3. נסיעות שהיו אמורות להגיע ולא הגיעו ----------
// נסיעה שהגיעה לנהג אחד מקבוצה מסוימת, ונהג אחר שמקבל מאותה קבוצה חיפש אותו דבר באותו רגע
const keysOf = (text) => [extractRideTicket(text), extractCoreRideText(text), rideFingerprint(text), normalizeText(text)].filter((k) => k && String(k).length >= 5);
const keyed = new Map();
const groupsOf = new Map();
for (const { phone, r } of pool) {
  for (const k of keysOf(r.text)) {
    const id = `${phone}|${k}`;
    keyed.set(id, [...(keyed.get(id) || []), r.at]);
  }
  if (r.groupJid) {
    const g = groupsOf.get(phone) || new Map();
    const span = g.get(r.groupJid) || [r.at, r.at];
    g.set(r.groupJid, [Math.min(span[0], r.at), Math.max(span[1], r.at)]);
    groupsOf.set(phone, g);
  }
}
const seenRide = new Set();
const missed = { compared: 0, arrived: 0, filtered: {}, suspected: [], byDriver: {} };
for (const { phone: source, r } of pool.sort((a, b) => a.r.at - b.r.at)) {
  if (!r.groupJid) continue;
  const id = `${r.groupJid}|${normalizeText(r.text)}|${Math.round(r.at / (5 * MIN))}`;
  if (seenRide.has(id)) continue;
  seenRide.add(id);
  for (const [phone, d] of drivers) {
    if (phone === source) continue;
    const span = groupsOf.get(phone)?.get(r.groupJid);
    if (!span || r.at < span[0] || r.at > span[1]) continue;
    if (!d.covered.some(([a, b]) => a <= r.at && r.at <= b)) continue;
    const s = sessionAt(phone, r.at, EDGE);
    if (!s) continue;
    const st = stateOf(s);
    if (!st.searches.length || !matchesAnySearch(r.text, st, r.group || "").ok) continue;
    missed.compared += 1;
    const keys = keysOf(r.text);
    if (keys.some((k) => (keyed.get(`${phone}|${k}`) || []).some((at) => Math.abs(at - r.at) <= 35 * MIN))) {
      missed.arrived += 1;
      continue;
    }
    const why = rejectReason(d.filters, { text: r.text, groupJid: r.groupJid, senderPhone: r.contact || "", senderName: r.dispatcher || "" }, r.at);
    if (why) {
      missed.filtered[why] = (missed.filtered[why] || 0) + 1;
      continue;
    }
    const name = nameOf(phone);
    missed.byDriver[name] = (missed.byDriver[name] || 0) + 1;
    missed.suspected.push({ at: new Date(r.at).toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" }), ms: r.at, name, search: s.searches.map((x) => x.text).join(" + "), group: r.group || "", source: r.source || "whatsapp", text: flat(r.text) });
  }
}

// ---------- 4. מה הבוט דחה (לוג pm2, 80 התווים הראשונים של כל הודעה) ----------
const rejected = new Map();
const logCounts = {};
for (const f of byName(/\.log|pm2|\.gz$/)) {
  for (const line of readText(f).split("\n")) {
    const kind = line.match(/\[(נדחה|נשלח לנהג|כפילות|עריכה) (\d+)/);
    if (!kind) continue;
    logCounts[kind[1]] = (logCounts[kind[1]] || 0) + 1;
    if (kind[1] !== "נדחה") continue;
    const m = line.match(/\[נדחה (\d+)\] .*? \| "(.*)"\s*$/);
    if (!m) continue;
    const text = m[2].replace(/ \/ /g, "\n").trim();
    const key = normalizeText(text);
    if (!key) continue;
    const hit = rejected.get(key) || { text, count: 0, phones: new Set() };
    hit.count += 1;
    hit.phones.add(m[1]);
    rejected.set(key, hit);
  }
}
const cityOnly = (text) => findPlaces(stripStationAndLinks(text) || text);
const noPlace = [];
const oneCity = [];
for (const x of rejected.values()) {
  if (nonRideReason(x.text)) continue;
  const places = cityOnly(x.text);
  const price = extractPrice(x.text);
  const row = { count: x.count, drivers: x.phones.size, text: flat(x.text) };
  if (!places.length && price) noPlace.push(row);
  else if (places.length && new Set(places.map((p) => p.city)).size === 1 && price) oneCity.push({ ...row, city: places[0].city });
}
const byCount = (a, b) => b.count - a.count;

// ---------- 5. כתובות ----------
const uniqueRides = new Map();
for (const { r } of pool) uniqueRides.set(normalizeText(r.text), r);
const address = { rides: 0, precision: {}, unknown: {} };
const unknown = new Map();
for (const r of uniqueRides.values()) {
  let a = null;
  try {
    a = rideAddress(r.text);
  } catch (err) {
    console.error(`rideAddress: ${err.message}`);
  }
  if (!a?.kind) continue;
  address.rides += 1;
  const p = a.pickup?.precision || "אין";
  address.precision[p] = (address.precision[p] || 0) + 1;
  for (const [side, city] of [[a.pickup, a.fromCity], [a.drop, a.toCity]]) {
    if (!side?.label || side.inside) continue;
    const known = side.point && !["city", "text"].includes(side.point.precision);
    if (known) continue;
    const key = `${city || "?"}|${normalizeText(side.label)}`;
    const u = unknown.get(key) || { city: city || "?", label: side.label, count: 0, samples: [], recognised: Boolean(city && spotsIn(side.label, city).length) };
    u.count += 1;
    if (u.samples.length < 2) u.samples.push(flat(r.text).slice(0, 120));
    unknown.set(key, u);
  }
}
address.unknownList = [...unknown.values()].sort(byCount);

// ---------- פלט ----------
const result = {
  window: { days: DAYS, from: new Date(SINCE).toISOString(), to: new Date(NOW).toISOString() },
  totals, perDriver, perDay, samples: stamps.length,
  verify: { ...verify, wrongCount: verify.wrong.length, junkCount: verify.junk.length },
  missed: { ...missed, suspectedCount: missed.suspected.length },
  log: { counts: logCounts, uniqueRejected: rejected.size, noPlace: noPlace.sort(byCount), oneCity: oneCity.sort(byCount) },
  address: { ...address, uniqueRides: uniqueRides.size },
};
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(result, null, 1));

const out = [];
const p = (s = "") => out.push(s);
p(`# ${DAYS} ימים: ${result.window.from} עד ${result.window.to}`);
p(`חיפושים ${totals.searches}, שעות חיפוש ${Math.round(totals.hours)}, נסיעות ${totals.rides}, בקשות ${totals.claims}`);
p("\n## נהגים\nשם | חיפושים (גולמי) | % | שעות | ימים | נסיעות (לפי היומן) | % | בקשות | ביצע | 30+ דק' בלי נסיעה | סוגים | חיפושים נפוצים | אפליקציה");
for (const d of perDriver) p([d.name + (d.admin ? " (מנהל)" : ""), `${d.searches} (${d.rawSearches})`, d.sharePct, d.hours, d.activeDays, `${d.rides} (${d.receivedDaily})`, d.ridesPct, `${d.claims}/${d.requested}`, d.done, d.noRides, JSON.stringify(d.kinds), d.topSearches.map(([t, n]) => `${t}×${n}`).join("; "), d.app ? `${d.app.version} · ${d.app.days} ימים` : "-"].join(" | "));
p("\n## לפי יום");
for (const d of perDay) p(JSON.stringify(d));
p(`\n## התאמה לחיפוש: נבדקו ${verify.checked}, מתאימות ${verify.ok}, לא מתאימות ${verify.wrong.length}, לפי מיקום ${verify.nearOnly}, בלי חיפוש רשום באותו רגע ${verify.noSession}, לא נסיעה ${verify.junk.length}`);
for (const w of verify.wrong.slice(0, 60)) p(`- [${w.search}] (${w.was}) ${w.text}`);
p("### לא נסיעה");
for (const w of verify.junk.slice(0, 40)) p(`- (${w.reason}) ${w.text}`);
p(`\n## חשד לפספוס: ${missed.suspected.length} מתוך ${missed.compared} (הגיעו ${missed.arrived}, סוננו לפי הגדרות ${JSON.stringify(missed.filtered)})`);
p(JSON.stringify(missed.byDriver));
for (const m of missed.suspected.slice(0, 60)) p(`- ${m.at} | ${m.name} | ${m.search} | ${m.source} | ${m.text}`);
p(`\n## לוג: ${JSON.stringify(logCounts)}, נדחו ${rejected.size} הודעות שונות`);
p(`### יש מחיר ואין שום מקום מוכר (${noPlace.length})`);
for (const x of noPlace.slice(0, 150)) p(`- ×${x.count} ${x.text}`);
p(`### מקום אחד בלבד (${oneCity.length})`);
for (const x of oneCity.slice(0, 150)) p(`- ×${x.count} [${x.city}] ${x.text}`);
p(`\n## כתובות: ${uniqueRides.size} נסיעות שונות, דיוק האיסוף ${JSON.stringify(address.precision)}`);
for (const u of address.unknownList.slice(0, 250)) p(`- ×${u.count} ${u.city} · ${u.label}${u.recognised ? " (מוכר, בלי נקודה)" : ""} | ${u.samples[0]}`);
fs.writeFileSync(path.join(OUT, "report.txt"), out.join("\n"));
console.log(out.slice(0, 3 + 2 + perDriver.length + perDay.length + 4).join("\n"));
console.log(`\nהדוח המלא: ${path.join(OUT, "report.txt")}`);

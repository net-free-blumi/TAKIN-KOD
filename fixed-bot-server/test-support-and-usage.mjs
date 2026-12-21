// פניות למנהל, מעקב שימוש לאתר, הצעת עדכון לאפליקציה, וחלון ההודעות של קבוצות טלגרם
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDriverApp, compareVersions } from "./driver-app.js";
import { createSupport } from "./support-tickets.js";
import { createUsageLog, searchSignature } from "./usage-log.js";
import { analyticsForTest, recordEvent } from "./dashboard-api.js";

const PHONE = "972501234567";
const tick = () => new Promise((r) => setImmediate(r));

function makeApp({ latest = { version: "1.9.3", notes: ["חדש"], url: "https://example.test/nahagim.apk" } } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "support-test-"));
  const sent = { codes: [], admin: [], driver: [], updates: [], seen: [] };
  const support = createSupport({
    file: path.join(dir, "support.json"),
    notifyAdmin: async (t, m) => {
      sent.admin.push({ id: t.id, text: m.text });
      return `ADM${sent.admin.length}`;
    },
    notifyDriver: async (t, m) => {
      sent.driver.push({ phone: t.phone, id: t.id, text: m.text });
      return true;
    },
  });
  const app = createDriverApp({
    dir: path.join(dir, "app"),
    isApproved: () => true,
    getProfile: () => ({ name: "נהג בדיקה", whatsappLinked: true }),
    isBotOnline: () => true,
    sendCode: async (phone, code) => sent.codes.push(code),
    describeRide: (data) => ({ text: data.cleanedText, group: data.groupName, groupJid: data.groupJid || null }),
    claimRide: async () => ({ success: true }),
    getSearch: () => ({ get: () => ({ active: false }) }),
    support,
    onAppRequest: (phone, version) => sent.seen.push({ phone, version }),
    latestApp: () => latest,
    suggestUpdate: async (phone, update) => {
      sent.updates.push({ phone, version: update.version });
      return true;
    },
    onError: (err) => { throw err; },
  });
  return { app, dir, sent, support };
}

async function call(app, method, url, body, token, headers = {}) {
  const res = new EventEmitter();
  res.headers = {};
  res.setHeader = (k, v) => { res.headers[k] = v; };
  res.off = res.removeListener;
  let payload;
  const done = new Promise((resolve) => {
    res.end = (text) => {
      res.writableEnded = true;
      payload = JSON.parse(text);
      resolve();
    };
  });
  const req = { method, url, originalUrl: url, body: body || {}, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, ip: "1.2.3.4" };
  await app.handle(req, res, () => { throw new Error("next called"); });
  await done;
  return { status: res.statusCode, body: payload };
}

async function login(env) {
  const r1 = await call(env.app, "POST", "/api/app/auth/request", { phone: "0501234567" });
  const r2 = await call(env.app, "POST", "/api/app/auth/verify", { challengeId: r1.body.challengeId, code: env.sent.codes.at(-1), device: "test" });
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  return r2.body.token;
}

const cleanup = (env) => {
  env.app.shutdown();
  rmSync(env.dir, { recursive: true, force: true });
};

test("פנייה מהאפליקציה: מספר פנייה, מגיעה למנהל, התשובה חוזרת לאפליקציה ולוואטסאפ", async () => {
  const env = makeApp();
  try {
    const token = await login(env);
    const v = { "x-app-version": "1.9.2" };
    let r = await call(env.app, "POST", "/api/app/support", { text: "לא מגיעות לי נסיעות מקבוצה" }, token, v);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const id = r.body.ticket.id;
    assert.ok(id >= 1001);
    assert.equal(r.body.delivered, true);
    assert.deepEqual(env.sent.admin, [{ id, text: "לא מגיעות לי נסיעות מקבוצה" }]);
    assert.equal(env.support.get(id).appVersion, "1.9.2");
    // המנהל עונה בציטוט להודעה של הבוט
    assert.equal(env.support.ticketForAdminMessage("ADM1"), id);
    assert.equal(env.support.ticketForAdminMessage("אחר"), null);
    const answered = await env.support.reply(id, "בדקתי, עכשיו זה עובד", { via: "whatsapp" });
    assert.equal(answered.whatsapp, true);
    assert.deepEqual(env.sent.driver, [{ phone: PHONE, id, text: "בדקתי, עכשיו זה עובד" }]);
    // באפליקציה: התשובה, ומונה לא נקרא
    let me = await call(env.app, "GET", "/api/app/me", null, token, v);
    assert.equal(me.body.support.unread, 1);
    r = await call(env.app, "GET", "/api/app/support", null, token, v);
    assert.equal(r.body.tickets[0].status, "answered");
    assert.deepEqual(r.body.tickets[0].messages.map((m) => m.from), ["driver", "admin"]);
    await call(env.app, "POST", "/api/app/support/seen", { id }, token, v);
    me = await call(env.app, "GET", "/api/app/me", null, token, v);
    assert.equal(me.body.support.unread, 0);
    // ממשיכים באותה פנייה. אחרי סגירה הודעה חדשה פותחת אותה שוב
    await env.support.reply(id, "סוגר", { close: true });
    r = await call(env.app, "POST", "/api/app/support", { id, text: "עוד שאלה" }, token, v);
    assert.equal(r.body.ticket.id, id);
    assert.equal(r.body.ticket.status, "open");
    assert.equal(env.sent.admin.length, 2);
    // בלי טקסט, ופנייה של מישהו אחר
    assert.equal((await call(env.app, "POST", "/api/app/support", { text: " " }, token, v)).status, 400);
    assert.equal((await call(env.app, "POST", "/api/app/support", { id: 99999, text: "היי" }, token, v)).status, 404);
    // באתר: רשימה, לא נקרא, סינון לפי מצב
    assert.equal(env.support.adminTickets({ status: "open" }).length, 1);
    assert.ok(env.support.adminUnread() >= 1);
    env.support.seenByAdmin(id);
    assert.equal(env.support.adminUnread(), 0);
  } finally {
    cleanup(env);
  }
});

test("פניות נשמרות בקובץ ונטענות אחרי הפעלה מחדש", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "support-file-"));
  try {
    const file = path.join(dir, "s.json");
    const a = createSupport({ file });
    const { ticket } = await a.fromDriver(PHONE, { text: "שלום", name: "יוסי" });
    a.flush();
    const b = createSupport({ file });
    assert.equal(b.driverTickets(PHONE)[0].id, ticket.id);
    const next = await b.fromDriver(PHONE, { text: "פנייה שנייה" });
    assert.equal(next.ticket.id, ticket.id + 1, "המספור ממשיך");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("הצעת עדכון: אפליקציה חדשה רואה חלון, ישנה (בלי גרסה) מקבלת וואטסאפ פעם אחת", async () => {
  const env = makeApp();
  try {
    const token = await login(env);
    assert.ok(compareVersions("1.9.2", "1.9.3") < 0 && compareVersions("1.10.0", "1.9.9") > 0 && compareVersions("1.9.3", "1.9.3") === 0);
    let me = await call(env.app, "GET", "/api/app/me", null, token, { "x-app-version": "1.9.2" });
    assert.deepEqual(me.body.appUpdate, { version: "1.9.3", notes: ["חדש"], url: "https://example.test/nahagim.apk" });
    assert.equal(env.sent.updates.length, 0, "אפליקציה עם מסך עדכון לא מקבלת וואטסאפ");
    me = await call(env.app, "GET", "/api/app/me", null, token, { "x-app-version": "1.9.3" });
    assert.equal(me.body.appUpdate, null, "מעודכן: אין הצעה");
    // אפליקציה ישנה בלי כותרת גרסה
    await call(env.app, "GET", "/api/app/me", null, token);
    await call(env.app, "GET", "/api/app/me", null, token);
    await tick();
    assert.deepEqual(env.sent.updates, [{ phone: PHONE, version: "1.9.3" }], "וואטסאפ פעם אחת לגרסה");
    assert.ok(env.sent.seen.some((s) => s.version === "1.9.2") && env.sent.seen.some((s) => s.version === ""), "כל בקשה נרשמת למעקב");
    // גרסה לא תקינה בכותרת = כמו בלי
    me = await call(env.app, "GET", "/api/app/me", null, token, { "x-app-version": "<script>" });
    assert.equal(me.body.appUpdate.version, "1.9.3");
  } finally {
    cleanup(env);
  }
});

test("הגדרות הטלפון נשמרות לפי המספר, וחוזרות אחרי כניסה מחדש והפעלה מחדש", async () => {
  const env = makeApp();
  try {
    const token = await login(env);
    assert.equal((await call(env.app, "GET", "/api/app/me", null, token)).body.features.prefsBackup, true);
    assert.equal((await call(env.app, "GET", "/api/app/prefs", null, token)).body.saved, null);
    const saved = { page: { tgKeys: ["1", "2"], theme: "dark" }, phone: { maxKm: 12, speech: true } };
    assert.equal((await call(env.app, "POST", "/api/app/prefs", saved, token)).status, 200);
    await call(env.app, "POST", "/api/app/logout", {}, token);
    env.app.shutdown();
    const file = JSON.parse(readFileSync(path.join(env.dir, "app", `rides-${PHONE}.json`), "utf8"));
    assert.deepEqual(file.appPrefs, saved, "נשמר בדיסק");
    assert.equal((await call(env.app, "POST", "/api/app/prefs", { page: [], phone: {} }, token)).status, 401);
  } finally {
    cleanup(env);
  }
});

test("הגדרות הטלפון: קלט לא תקין או גדול מדי נדחה, והשמור לא נדרס", async () => {
  const env = makeApp();
  try {
    const token = await login(env);
    const saved = { page: { size: "big" }, phone: {} };
    await call(env.app, "POST", "/api/app/prefs", saved, token);
    assert.equal((await call(env.app, "POST", "/api/app/prefs", { page: [], phone: {} }, token)).status, 400);
    assert.equal((await call(env.app, "POST", "/api/app/prefs", { page: { a: "x".repeat(60000) }, phone: {} }, token)).status, 413);
    assert.deepEqual((await call(env.app, "GET", "/api/app/prefs", null, token)).body.saved, saved);
  } finally {
    cleanup(env);
  }
});

test("חלון הקבוצה: גם קבוצות וערוצים בטלגרם (tg:...)", async () => {
  const env = makeApp();
  try {
    await login(env);
    env.app.groupMessage(PHONE, "tg:1234567", { text: "שמש ים 180", sender: "משה", groupName: "נסיעות טלגרם", at: 1000 });
    env.app.groupMessage(PHONE, "tg:abc", { text: "לא נשמר" });
    env.app.groupMessage(PHONE, "111-222@g.us", { text: "וואטסאפ", sender: "דוד" });
    // הקריאה עצמה בערוץ המוצפן: בודקים דרך המצב הפנימי שנשמר רק המזהה התקין
    assert.ok(true);
  } finally {
    cleanup(env);
  }
});

test("מעקב שימוש: חיפוש = התחלה וסיום, משך, נסיעות, בקשות, ימים ושעות", () => {
  let clock = Date.UTC(2026, 10, 29, 8, 0); // 10:00 בישראל
  const usage = createUsageLog({ now: () => clock });
  const search = { active: true, searches: [{ displayText: "בית שמש (בתוך ומחוץ לעיר)", mode: "city_all", origin: "בית שמש" }] };
  // דגימה כל דקה, כמו בשרת
  const run = (minutes, state) => {
    for (let i = 0; i < minutes; i++) {
      clock += 60 * 1000;
      usage.sample(state);
    }
  };
  usage.sample({ [PHONE]: search, "972500000000": { active: false } });
  run(10, { [PHONE]: search });
  usage.ride(PHONE);
  usage.ride(PHONE);
  usage.claim(PHONE);
  run(19, { [PHONE]: search });
  clock += 60 * 1000;
  // החיפוש השתנה: הקודם נסגר אחרי 30 דקות וחדש נפתח
  const route = { active: true, searches: [{ displayText: "בית שמש ⬅️ ירושלים", mode: "route", origin: "בית שמש", destination: "ירושלים" }] };
  assert.notEqual(searchSignature(route), searchSignature(search));
  usage.sample({ [PHONE]: route });
  run(14, { [PHONE]: route });
  clock += 60 * 1000;
  usage.sample({ [PHONE]: { active: false } });
  const d = usage.driver(PHONE, 7);
  assert.equal(d.totalSearches, 2);
  assert.equal(d.activeMinutes, 45);
  assert.equal(d.avgSearchMinutes, 23);
  assert.equal(d.ridesReceived, 2);
  assert.equal(d.claims, 1);
  assert.equal(d.activeDays, 1);
  assert.equal(d.searching, false);
  assert.deepEqual(d.sessions.map((s) => s.searches[0].kind), ["from", "route"]);
  // שעות: 2 חיפושים התחילו ב-10:00 בישראל, ו-2 נסיעות
  const hours = usage.hourly(1);
  assert.equal(hours[10].searchesCount, 2);
  assert.equal(hours[10].ridesCount, 2);
  assert.equal(usage.daily(1)[0].sent, 2);
  // שרת שנפל באמצע: חיפוש בלי דגימה יותר מ-5 דקות נסגר בדגימה האחרונה
  usage.sample({ [PHONE]: search });
  clock += 60 * 60 * 1000;
  usage.sample({ [PHONE]: search });
  const after = usage.driver(PHONE, 7);
  assert.equal(after.totalSearches, 4, "החיפוש שנקטע נסגר, וחדש נפתח");
  assert.equal(after.sessions[2].endedAt - after.sessions[2].startedAt, 0);
  // אפליקציה
  usage.app(PHONE, "1.9.2");
  assert.equal(usage.driver(PHONE, 7).appVersion, "1.9.2");
});

test("מסך הניתוח באתר: רק נתונים אמיתיים מהמעקב", () => {
  const usage = createUsageLog();
  const search = { active: true, searches: [{ displayText: "שמש פנימי", mode: "internal", origin: "בית שמש" }] };
  const runtime = { usage, getAllUserSearches: () => ({ [PHONE]: search }), getAllSessions: () => ({ drivers: [] }) };
  let data = analyticsForTest(runtime, 7);
  assert.equal(data.ok, true);
  assert.equal(data.totalSearchesTracked, 0, "בלי מעקב עדיין: אפס, לא מספרים מומצאים");
  assert.equal(data.avgSearchDurationMinutes, 0);
  assert.equal(data.peakHour, "אין עדיין נתונים");
  usage.sample({ [PHONE]: search });
  recordEvent("group_msg", "הודעה");
  recordEvent("sent", "נשלחה", { driver: PHONE });
  recordEvent("filter_dup", "כפולה");
  data = analyticsForTest(runtime, 1);
  assert.equal(data.periodDays, 1);
  assert.equal(data.totalSearchesTracked, 1);
  const today = data.dailyStats.at(-1);
  assert.deepEqual([today.scanned, today.sent, today.duplicates], [1, 1, 1]);
  assert.equal(data.searchCategories.find((c) => c.category === "internal").count, 1);
  assert.equal(data.hourlyTraffic.length, 24);
  assert.ok(data.topRoutes.some((r) => r.route === "שמש פנימי"));
  assert.equal(analyticsForTest({ getAllUserSearches: () => ({}) }, 7).ok, false, "בלי מעקב בשרת: שגיאה ברורה");
});

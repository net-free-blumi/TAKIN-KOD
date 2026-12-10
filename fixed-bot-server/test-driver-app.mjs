// בדיקות לאפליקציית הנהגים: הקראה, נקודת איסוף, דיווח, קבוצות טלגרם, חיבור טלגרם ומחיקה מהיומן.
//   node test-driver-app.mjs
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { claimLinkOf, claimPageOf, composeSpeech, describeRoute } from "./driver-app-route.js";
import { createDriverApp } from "./driver-app.js";
import { buildReport, cleanDeviceInfo } from "./driver-app-report.js";
import { looksLikeStation, readFilters } from "./driver-app-filters.js";
import { BEIT_SHEMESH_ZONES, calculateDistanceKm } from "./geo-helper.js";
import { plainApprovalJid } from "./users-manager.js";
import { approvedPlainText } from "./bot-ui.js";
import { createRidePublisher } from "./ride-publisher.js";
import { createBilling } from "./billing.js";
import { buildWeeklySummaryText, rangeText, weekDays } from "./weekly-summary.js";

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// ---------- הקראה ונקודת איסוף ----------

test("ריש לקיש = רמה ד, ולא מרכז העיר ליד נעימי", () => {
  const r = describeRoute("פנימי שמש\nריש לקיש 12\nלרמה ב\n50 ש");
  const dalet = BEIT_SHEMESH_ZONES["רמה ד"];
  // הנקודה האמיתית של הבית (OpenStreetMap), בתוך רמה ד
  assert.ok(calculateDistanceKm(dalet.lat, dalet.lng, r.pickup.lat, r.pickup.lng).km < 1.5, JSON.stringify(r.pickup));
  const naimi = BEIT_SHEMESH_ZONES["קניון נעימי"];
  const { km } = calculateDistanceKm(naimi.lat, naimi.lng, r.pickup.lat, r.pickup.lng);
  assert.ok(km > 4, `צריך להיות רחוק מנעימי, יצא ${km}`);
  assert.equal(r.spokenDetail, "מריש לקיש 12, רמה דלת, לרמה בית");
});

test("בלי כתובת מזוהה: מרכז העיר מסומן approx", () => {
  const r = describeRoute("שמש לבב 150");
  assert.equal(r.pickup.approx, true);
  const r2 = describeRoute("בית שמש לירושלים גאולה 200");
  assert.equal(r2.pickup.approx, true);
});

test("בין-עירוני: הכתובת גם בשורה שאחרי היעד", () => {
  const r = describeRoute("שמש ים 180\nריש לקיש");
  assert.equal(r.spokenDetail, "מבית שמש לירושלים. איסוף מריש לקיש, רמה דלת");
  assert.ok(!r.pickup.approx);
});

test("הקראה עם פרטים: מאיפה לאן, כתובת, שכונה, יעד וזמן", () => {
  assert.equal(describeRoute("שמש פנימי ריש לקיש לנעימי 40").spokenDetail, "מריש לקיש, רמה דלת, לנעימי");
  assert.equal(describeRoute("פ שמש מ ג ל ד 40").spokenDetail, "מרמה גימל לרמה דלת");
  assert.equal(describeRoute("נסיעה עכשיו מהקריה לרמה ג").spokenDetail, "מהקריה לרמה גימל");
  assert.equal(describeRoute("ירושלים פנימי רמות לגילה 60").spokenDetail, "מרמות לגילה");
  assert.equal(describeRoute("בית שמש לירושלים גאולה 200").spokenDetail, "מבית שמש לירושלים, גאולה");
  // בלי פרטים חשובים: רק הערים
  assert.equal(describeRoute("שמש לבב").spokenDetail, "מבית שמש לבני ברק");
  // בלי פרטים: רק מאיפה לאן
  assert.equal(describeRoute("שמש פנימי ריש לקיש לנעימי 40").spoken, "מריש לקיש לנעימי");
  assert.equal(describeRoute("שמש ים 180\nריש לקיש").spoken, "מבית שמש לירושלים");
});

test("הקראה: זמן, רכב ונהגת. בלי תחנה, סדרן ו'לבקש פה'", () => {
  const r = describeRoute("8:30\nים שמש 200\nבקעה\n7 מקומות\nנהגת בלבד\nלבקש פה בלבד\n◂ סדרן המובילים");
  assert.equal(r.spokenDetail, "מירושלים לבית שמש. איסוף מבקעה. בשעה 8:30. רכב 7 מקומות. נהגת בלבד");
  // "6 קטן" של הנסיעה השנייה באותה הודעה לא שייך לראשונה
  const two = describeRoute("ים ביתר 170\nסלונים זמנים\nשמש ים 300\n6 קטן");
  assert.equal(two.spokenDetail, "מירושלים לביתר עילית. איסוף מסלונים");
  assert.equal(describeRoute("שמש שדה 220").spoken, "מבית שמש לנמל התעופה");
});

test("שם תחנה בשורה הראשונה לא נקרא ולא נחשב למקום", () => {
  const r = describeRoute("💪ביג דרייבר💪\nשמש פנימי\nחולדה הנביאה לנחל לכיש\nwa.me/972500000000");
  assert.equal(r.spokenDetail, "מחולדה הנביאה, רמה גימל, לנחל לכיש, רמה אלף");
  assert.ok(!r.spokenFull.includes("דרייבר"), r.spokenFull);
  const gimel = BEIT_SHEMESH_ZONES["רמה ג"];
  assert.ok(calculateDistanceKm(gimel.lat, gimel.lng, r.pickup.lat, r.pickup.lng).km < 1.5, JSON.stringify(r.pickup));
});

test("\"לא\" ו\"מה\" בטקסט לא הופכים לשכונה", () => {
  const r = describeRoute("שמש פנימי מי לא רוצה נסיעה מה קורה 40");
  assert.ok(!/רמה/.test(r.spokenDetail), r.spokenDetail);
  assert.equal(r.pickup.approx, true);
});

test("ההודעה: עד 3 שורות", () => {
  const r = describeRoute("שמש פנימי\nריש לקיש\nלרמה ב\nדחוף מאוד\nעם מזוודות");
  assert.ok(!r.spokenFull.includes("מזוודות"), r.spokenFull);
});

// ---------- שרת האפליקציה ----------

function makeApp(overrides = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "driver-app-test-"));
  const sent = { codes: [], reports: [], guides: [] };
  const searches = new Map([["972501234567", { active: true, searches: [{ id: "a", displayText: "פנוי בית שמש", mode: "city_all" }] }]]);
  let telegramConnected = overrides.telegramConnected ?? true;
  const app = createDriverApp({
    dir,
    isApproved: () => true,
    getProfile: () => ({ name: "נהג בדיקה", whatsappLinked: true }),
    isBotOnline: () => true,
    sendCode: async (phone, code) => sent.codes.push(code),
    describeRide: (data) => ({ text: data.cleanedText, ...describeRoute(data.cleanedText), claimLink: claimLinkOf(data.rawText || data.cleanedText), claimPage: claimLinkOf(data.rawText || data.cleanedText) ? null : claimPageOf(data.rawText || data.cleanedText), group: data.groupName, source: data.isTelegram ? "telegram" : "whatsapp" }),
    claimRide: async () => { sent.claims = (sent.claims || 0) + 1; return { success: true }; },
    getSearch: () => ({ get: (phone) => searches.get(phone) || { active: false } }),
    listGroups: async () => [{ id: "111-222@g.us", name: "קבוצת וואטסאפ", size: 5 }],
    listTelegramGroups: async () => (telegramConnected ? [{ id: "tg:777", name: "נסיעות שמש", size: 0, channel: true }] : null),
    sendReport: async (phone, text) => {
      sent.reports.push({ phone, text });
      return overrides.reportFails ? false : true;
    },
    sendTelegramGuide: async (phone) => {
      sent.guides.push(phone);
      return true;
    },
    describeSearch: (s) => s.mode,
    telegram: {
      status: () => ({ connected: telegramConnected, hasSavedSession: telegramConnected }),
      request: async () => ({}),
      verify: async () => ({}),
      disconnect: async () => {
        telegramConnected = false;
        return { success: true };
      },
      botLink: () => ({ enabled: true, linked: false, username: "Nsiot_bot", link: "https://t.me/Nsiot_bot?start=p972501234567_abcdef1234" }),
    },
    onError: (err) => { throw err; },
    ...overrides.options,
  });
  return { app, dir, sent, setTelegram: (on) => { telegramConnected = on; } };
}

async function call(app, method, url, body, token) {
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
  const req = { method, url, originalUrl: url, body: body || {}, headers: token ? { authorization: `Bearer ${token}` } : {}, ip: "1.2.3.4" };
  await app.handle(req, res, () => { throw new Error("next called"); });
  await done;
  return { status: res.statusCode, body: payload };
}

async function login(env) {
  const r1 = await call(env.app, "POST", "/api/app/auth/request", { phone: "0501234567" });
  assert.equal(r1.status, 200, JSON.stringify(r1.body));
  const r2 = await call(env.app, "POST", "/api/app/auth/verify", { challengeId: r1.body.challengeId, code: env.sent.codes.at(-1), device: "test" });
  assert.equal(r2.status, 200, JSON.stringify(r2.body));
  return r2.body.token;
}

function cleanup(env) {
  env.app.shutdown();
  rmSync(env.dir, { recursive: true, force: true });
}

test("דיווח: נשלח עם הטקסט, הנסיעה האחרונה, החיפוש וההגדרות", async () => {
  const env = makeApp();
  try {
    const token = await login(env);
    env.app.addRide("972501234567", { cleanedText: "פנימי שמש\nריש לקיש 12\nלרמה ב\n50 ש", groupName: "נסיעות שמש" });
    await call(env.app, "POST", "/api/app/filters", { minPrice: 40, blockedGroups: ["tg:777"] }, token);
    const r = await call(env.app, "POST", "/api/app/report", {
      text: "ההקראה לא אמרה את השכונה",
      device: { version: "1.6.0", speech: true, speechMode: "detail", location: true, locationAllowed: true, maxKm: 15, secret: "x".repeat(50) },
    }, token);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(env.sent.reports.length, 1);
    const text = env.sent.reports[0].text;
    for (const part of ["ההקראה לא אמרה את השכונה", "ריש לקיש 12", "נסיעות שמש", "פנוי בית שמש", "מחיר מינימום: 40", "טלגרם 1", "גרסה 1.6.0", "כתובת ושכונה", "עד 15 ק\"מ", "0501234567"]) {
      assert.ok(text.includes(part), `חסר בדיווח: ${part}\n${text}`);
    }
    assert.ok(!text.includes("x".repeat(50)), "מפתח לא מוכר מהטלפון לא נכנס לדיווח");
    // דיווח שני מיד: נחסם
    const again = await call(env.app, "POST", "/api/app/report", { text: "עוד משהו" }, token);
    assert.equal(again.status, 429);
    // בלי טקסט
    const empty = await call(env.app, "POST", "/api/app/report", { text: " " }, token);
    assert.equal(empty.status, 400);
    // בלי התחברות
    const anon = await call(env.app, "POST", "/api/app/report", { text: "בדיקה" });
    assert.equal(anon.status, 401);
  } finally {
    cleanup(env);
  }
});

test("דיווח שלא נשלח מחזיר שגיאה ואפשר לנסות שוב", async () => {
  const env = makeApp({ reportFails: true });
  try {
    const token = await login(env);
    const r = await call(env.app, "POST", "/api/app/report", { text: "בדיקה" }, token);
    assert.equal(r.status, 503);
    const again = await call(env.app, "POST", "/api/app/report", { text: "בדיקה" }, token);
    assert.equal(again.status, 503, "כישלון לא נספר בהגבלה");
  } finally {
    cleanup(env);
  }
});

test("קבוצות טלגרם: רשימה נפרדת, רק לנהג מחובר, והסינון חל עליהן", async () => {
  const env = makeApp();
  try {
    const token = await login(env);
    const me = await call(env.app, "GET", "/api/app/me", null, token);
    assert.equal(me.body.telegram.connected, true);
    assert.equal(me.body.features.telegramGroups, true);
    const wa = await call(env.app, "GET", "/api/app/groups", null, token);
    assert.deepEqual(wa.body.groups.map((g) => g.id), ["111-222@g.us"]);
    const tg = await call(env.app, "GET", "/api/app/telegram/groups", null, token);
    assert.deepEqual(tg.body.groups.map((g) => g.id), ["tg:777"]);
    await call(env.app, "POST", "/api/app/filters", { blockedGroups: ["tg:777"] }, token);
    assert.equal(env.app.filterRide("972501234567", { text: "שמש ים", groupJid: "tg:777" }), "קבוצה שהנהג כיבה");
    assert.equal(env.app.filterRide("972501234567", { text: "שמש ים", groupJid: "tg:778" }), null);

    env.setTelegram(false);
    const off = await call(env.app, "GET", "/api/app/telegram/groups", null, token);
    assert.equal(off.status, 409);
    const me2 = await call(env.app, "GET", "/api/app/me", null, token);
    assert.equal(me2.body.telegram.connected, false);
  } finally {
    cleanup(env);
  }
});

test("חיבור טלגרם מהאפליקציה: מצב בלי סודות, מדריך בוואטסאפ וניתוק", async () => {
  const env = makeApp();
  try {
    const token = await login(env);
    const state = await call(env.app, "GET", "/api/app/telegram", null, token);
    assert.equal(state.status, 200);
    assert.equal(state.body.bot.enabled, true);
    assert.equal(state.body.bot.linked, false);
    assert.ok(!JSON.stringify(state.body).includes("start="), "הקישור החתום לא עובר בבקשה רגילה");
    const me = await call(env.app, "GET", "/api/app/me", null, token);
    assert.ok(!JSON.stringify(me.body).includes("start="));

    const guide = await call(env.app, "POST", "/api/app/telegram/guide", {}, token);
    assert.equal(guide.status, 200);
    assert.deepEqual(env.sent.guides, ["972501234567"]);
    const twice = await call(env.app, "POST", "/api/app/telegram/guide", {}, token);
    assert.equal(twice.status, 429);

    const off = await call(env.app, "POST", "/api/app/telegram/disconnect", {}, token);
    assert.equal(off.status, 200);
    const after = await call(env.app, "GET", "/api/app/telegram", null, token);
    assert.equal(after.body.connected, false);
  } finally {
    cleanup(env);
  }
});

test("הגדרות הקראה: כותרת, זמן, מבקש זמן הגעה ופרטים לפי בחירת הנהג", () => {
  const inside = describeRoute("פנימי שמש 50\nרמה ד נהר הירדן לרמה ב").speech;
  assert.equal(composeSpeech(inside), "מנהר הירדן, רמה דלת, לרמה בית");
  assert.equal(composeSpeech(inside, { title: true }), "פנימי בית שמש. מנהר הירדן, רמה דלת, לרמה בית");
  assert.equal(composeSpeech(inside, { detail: false }), "מנהר הירדן לרמה בית");
  // בלי כתובת: הכותרת היא כל המסלול, גם כשהיא כבויה
  assert.equal(composeSpeech(describeRoute("פ שמש 50").speech), "פנימי בית שמש");
  const eta = describeRoute("שמש ים 170\nבן צבי זמן\n7 מקומות").speech;
  assert.equal(composeSpeech(eta), "מבית שמש לירושלים. איסוף מבן צבי. רכב 7 מקומות");
  assert.equal(composeSpeech(eta, { eta: true, extras: false }), "מבית שמש לירושלים. איסוף מבן צבי. מבקש זמן הגעה");
  const at = describeRoute("8:30\nים שמש 200\nבקעה").speech;
  assert.equal(composeSpeech(at), "מירושלים לבית שמש. איסוף מבקעה. בשעה 8:30");
  assert.equal(composeSpeech(at, { time: false }), "מירושלים לבית שמש. איסוף מבקעה");
  assert.equal(composeSpeech(at, { pickup: false }), "מירושלים לבית שמש. בשעה 8:30");
  // "מד' לב' נהר הירדן": משכונה לשכונה, הרחוב בתוך רמה ב'
  assert.equal(describeRoute("מד' לב' נהר הירדן 30", { group: "פנימי שמש" }).speech.route, "מרמה דלת לנהר הירדן, רמה בית");
});

test("שורת קישור אינה כתובת, ו'רמה א ד זמן' היא משכונה לשכונה", () => {
  const d = describeRoute("*שמש פנימי 70ש*\n*רמה א ד זמן*\n*נהגת בלבד*\nבקישור 👈 t.me/prod_drivebot?start=t-828493905-0pen3d", { group: "תגבור" });
  assert.equal(d.title, "פנימי שמש · רמה א' ← רמה ד'");
  assert.ok(!/קישור/.test(d.spokenDetail), d.spokenDetail);
  assert.ok(!/קישור/.test(describeRoute("שמש פנימי 60\nנהר הירדן\nלחצו כאן לבקשת הנסיעה").title));
});

test("מילות מילוי לא נקראות כמקום, ו'·' לא נקרא", () => {
  assert.equal(describeRoute("ספר שדה 140\nאני משלם ביט פייבוקס העברה במקום").spokenDetail, "ממודיעין עילית לנמל התעופה");
  assert.equal(describeRoute("ספר שמש 200\nספיישל\nעיצוב\nע קבלה").title, "מודיעין עילית ← בית שמש");
  assert.ok(!/·/.test(describeRoute("ים עמק האלה 400ש הלוש\nהר נוף").spokenDetail));
});

test("קישורי תפיסה: דף תחנה, ובלי קישור רדאר", () => {
  const panel = "*שדה בב 140ש*\n👇 *לחצו כאן לבקשת הנסיעה* 👇\nhttps://bot.station-management-panel.com/r/3nR8-b5-bb41\n\nhttps://bot.station-management-panel.com/telerider/\nhttps://t.me/rider_group";
  assert.equal(claimLinkOf(panel), null);
  assert.equal(claimPageOf(panel), "https://bot.station-management-panel.com/r/3nR8-b5-bb41");
  assert.equal(claimPageOf("https://bot.station-management-panel.com/telerider/"), null);
  assert.equal(claimLinkOf("לבקשה wa.me/972543909825?text=ת+45a33\nרדאר wa.me/972543909825?text=רדאר"), "https://wa.me/972543909825?text=ת+45a33");
  assert.equal(claimLinkOf("התראות: wa.me/972543909825?text=רדאר"), null);
});

test("נסיעה עם דף בקשה של תחנה: ת אחד, מסמן שביקשת", async () => {
  const env = makeApp();
  try {
    const token = await login(env);
    const handle = env.app.addRide("972501234567", { cleanedText: "שדה בב 140", rawText: "שדה בב 140\nhttps://bot.station-management-panel.com/r/3nR8-b5-bb41", groupName: "קבוצה" });
    const list = await call(env.app, "GET", "/api/app/rides", null, token);
    const ride = list.body.rides.find((r) => r.id === handle.id);
    assert.equal(ride.claimLink, null);
    assert.equal(ride.claimPage, "https://bot.station-management-panel.com/r/3nR8-b5-bb41");
    const claim = await call(env.app, "POST", "/api/app/rides/claim", { id: handle.id, viaLink: true }, token);
    assert.equal(claim.status, 200);
    assert.equal(claim.body.ride.status, "requested");
  } finally {
    cleanup(env);
  }
});

test("נסיעה עם קישור תפיסה: ת אחד, מסמן שביקשת בלי לשלוח כלום", async () => {
  const env = makeApp();
  try {
    const token = await login(env);
    const handle = env.app.addRide("972501234567", { cleanedText: "שמש ים 180", rawText: "שמש ים 180\nt.me/prod_drivebot?start=t-908172129-gd66wp", groupName: "קבוצה" });
    const list = await call(env.app, "GET", "/api/app/rides", null, token);
    const ride = list.body.rides.find((r) => r.id === handle.id);
    assert.equal(ride.claimLink, "https://t.me/prod_drivebot?start=t-908172129-gd66wp");
    const claim = await call(env.app, "POST", "/api/app/rides/claim", { id: handle.id, viaLink: true }, token);
    assert.equal(claim.status, 200);
    assert.equal(claim.body.ride.status, "requested");
    assert.equal(env.sent.claims || 0, 0);
    // נסיעה בלי קישור: viaLink נדחה
    const plain = env.app.addRide("972501234567", { cleanedText: "שמש ים 150", groupName: "קבוצה" });
    const bad = await call(env.app, "POST", "/api/app/rides/claim", { id: plain.id, viaLink: true }, token);
    assert.equal(bad.status, 400);
  } finally {
    cleanup(env);
  }
});

test("מחיקה מ\"הנסיעות שלי\": נסיעה שהתבקשה נעלמת מהיומן ומהספירה", async () => {
  const env = makeApp();
  try {
    const token = await login(env);
    const handle = env.app.addRide("972501234567", { cleanedText: "שמש ים 180", groupName: "קבוצה" });
    env.app.linkAlert(handle, "alert-1");
    env.app.markRequested("972501234567", "alert-1");
    const mine = await call(env.app, "GET", "/api/app/rides?view=mine", null, token);
    assert.equal(mine.body.rides.length, 1);
    const removed = await call(env.app, "POST", "/api/app/log/remove", { id: handle.id }, token);
    assert.equal(removed.status, 200);
    const after = await call(env.app, "GET", "/api/app/rides?view=mine", null, token);
    assert.equal(after.body.rides.length, 0);
    const log = await call(env.app, "GET", "/api/app/log", null, token);
    assert.equal(log.body.rides.length, 0);
  } finally {
    cleanup(env);
  }
});

test("עמלת סדרן (תותים): 12% ברירת מחדל, סכום, בלי, שינוי מהבוט ומהאפליקציה, וסיכומים", async () => {
  const env = makeApp();
  try {
    const token = await login(env);
    const phone = "972501234567";
    const handle = env.app.addRide(phone, { cleanedText: "שמש ים 150", groupName: "קבוצה" });
    env.app.linkAlert(handle, "alert-f");
    env.app.markRequested(phone, "alert-f");
    env.app.setOutcomeByAlert(phone, "alert-f", "got");

    // מהבוט: ברירת המחדל 12%, ואז סכום ידני ובלי עמלה
    assert.equal(env.app.feeInfoByAlert(phone, "alert-f").defaultPct, 12);
    assert.equal(env.app.setFeeByAlert(phone, "alert-f", { pct: 12 }).fee.pct, 12);
    assert.equal(env.app.setFeeByAlert(phone, "nope", { pct: 12 }), null);
    assert.throws(() => env.app.setFeeByAlert(phone, "alert-f", { pct: 150 }));

    // סיימתי עם מחיר: 12% מ-150 = 18, נשאר 132
    const done = await call(env.app, "POST", "/api/app/rides/outcome", { id: handle.id, status: "done", price: 150 }, token);
    assert.equal(done.status, 200);
    assert.equal(done.body.ride.feeAmount, 18);
    let me = await call(env.app, "GET", "/api/app/me", null, token);
    assert.deepEqual(me.body.stats.today, { count: 1, income: 150, fee: 18, net: 132 });
    assert.equal(me.body.feePct, 12);

    // שינוי מהאפליקציה: סכום ידני, ואז בלי עמלה, ואז אחוז חדש כברירת מחדל
    const amount = await call(env.app, "POST", "/api/app/rides/fee", { id: handle.id, fee: { amount: 25 } }, token);
    assert.equal(amount.body.ride.feeAmount, 25);
    assert.equal(amount.body.stats.month.net, 125);
    const none = await call(env.app, "POST", "/api/app/rides/fee", { id: handle.id, fee: { none: true } }, token);
    assert.equal(none.body.stats.month.fee, 0);
    const pct = await call(env.app, "POST", "/api/app/rides/fee", { id: handle.id, fee: { pct: 10 }, makeDefault: true }, token);
    assert.equal(pct.body.ride.feeAmount, 15);
    assert.equal(pct.body.feePct, 10);
    const bad = await call(env.app, "POST", "/api/app/rides/fee", { id: handle.id, fee: { pct: 0 } }, token);
    assert.equal(bad.status, 400);

    // עריכה מהיומן: שינוי מחיר מחשב מחדש את האחוז
    const edit = await call(env.app, "POST", "/api/app/log/edit", { id: handle.id, price: 200 }, token);
    assert.equal(edit.body.ride.feeAmount, 20);
    const log = await call(env.app, "GET", "/api/app/log", null, token);
    assert.deepEqual(log.body.total, { count: 1, income: 200, fee: 20, net: 180 });
    const week = await call(env.app, "GET", "/api/app/week", null, token);
    assert.equal(week.body.week.rides.fee, 20);
    assert.equal(env.app.monthStats(phone).month.net, 180);

    // נסיעה ידנית עם עמלה
    const manual = await call(env.app, "POST", "/api/app/log/add", { from: "א", to: "ב", price: 100, fee: { amount: 12 } }, token);
    assert.equal(manual.body.ride.feeAmount, 12);
    me = await call(env.app, "GET", "/api/app/me", null, token);
    assert.deepEqual(me.body.stats.month, { count: 2, income: 300, fee: 32, net: 268 });
  } finally {
    cleanup(env);
  }
});

test("הפצה באפליקציה: רשימה, הפצה, מבקש כהתראה, תן לו ושגיאות ברורות", async () => {
  const groupsSent = [];
  const pub = createRidePublisher({
    getSock: () => ({ sendMessage: async (jid, content) => { groupsSent.push({ jid, text: content.text }); return { key: { id: `M${groupsSent.length}` } }; } }),
    sleep: () => new Promise(() => {}), // השליחה לקבוצה השנייה מחכה
    notify: (phone, event) => env.app.publishEvent(phone, event), // כמו ב-index.js
    onError: (err) => { throw err; },
  });
  // eslint-disable-next-line prefer-const
  var env = makeApp({ options: { getPublisher: () => pub, getSession: () => ({ status: "connected" }) } });
  try {
    const token = await login(env);
    const me = await call(env.app, "GET", "/api/app/me", null, token);
    assert.equal(me.body.features.publish, true);
    const empty = await call(env.app, "POST", "/api/app/publish/start", { text: "שמש ים 180" }, token);
    assert.equal(empty.status, 400);
    assert.match(empty.body.error, /ריקה/);
    const tooMany = await call(env.app, "POST", "/api/app/publish/list", { no: 1, groups: Array.from({ length: 51 }, (_, i) => ({ id: `${i}@g.us`, name: "x" })) }, token);
    assert.equal(tooMany.status, 400);
    const saved = await call(env.app, "POST", "/api/app/publish/list", { no: 1, groups: [{ id: "1@g.us", name: "א" }, { id: "2@g.us", name: "ב" }, { id: "not-a-group", name: "ג" }] }, token);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.list.groups.length, 2);

    // נקודת התחלה להתראות
    const first = await call(env.app, "GET", "/api/app/events", null, token);
    const after = first.body.cursor;
    const started = await call(env.app, "POST", "/api/app/publish/start", { text: "שמש ים 180", list: 1, customerPhone: "054-312-8890" }, token);
    assert.equal(started.status, 200, JSON.stringify(started.body));
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(groupsSent, [{ jid: "1@g.us", text: "שמש ים 180" }]);

    pub.onGroupMessage("972501234567", {
      message: { extendedTextMessage: { text: "ת", contextInfo: { stanzaId: "M1" } } },
      msgKey: { id: "R1", participant: "972533333333@s.whatsapp.net" },
      groupJid: "1@g.us", senderPhone: "972533333333", senderName: "יוסי", text: "ת",
    });
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    // ההתראה בטלפון: מבקש חדש, גם בלי חיפוש פעיל
    const ev = await call(env.app, "GET", `/api/app/events?after=${after}&pub=1`, null, token);
    const request = ev.body.pubs.find((p) => p.type === "request");
    assert.equal(request?.name, "יוסי");
    assert.ok(ev.body.pubSeq > 1);

    const state = await call(env.app, "GET", "/api/app/publish", null, token);
    const job = state.body.jobs[0];
    assert.equal(job.state, "stopped");
    assert.equal(job.requesters[0].phone, "972533333333");
    assert.equal(state.body.connected, true);

    const given = await call(env.app, "POST", "/api/app/publish/give", { id: job.id, n: 1 }, token);
    assert.equal(given.status, 200, JSON.stringify(given.body));
    assert.match(groupsSent.at(-1).text, /0543128890/);
    const missing = await call(env.app, "POST", "/api/app/publish/stop", { id: "999" }, token);
    assert.equal(missing.status, 404);
  } finally {
    pub.shutdown();
    cleanup(env);
  }
});

test("מנוי באפליקציה: מצב ב-/me, שילמתי מגיע למנהל, מנוי שהסתיים חוסם חיפוש ובקשה", async () => {
  const clock = { t: Date.UTC(2026, 10, 26, 8) };
  const billing = createBilling({ now: () => clock.t, onError: (e) => { throw e; } });
  const claims = [];
  const env = makeApp({ options: { billing, notifyPaid: async (phone, claim) => { claims.push({ phone, claim }); return true; } } });
  try {
    const token = await login(env);
    let me = await call(env.app, "GET", "/api/app/me", null, token);
    assert.equal(me.body.billing.enabled, false, "כבוי כברירת מחדל");
    assert.equal(me.body.features.billing, true);
    const off = await call(env.app, "POST", "/api/app/billing/paid", {}, token);
    assert.equal(off.status, 409);
    billing.setSettings({ enabled: true });
    me = await call(env.app, "GET", "/api/app/me", null, token);
    assert.equal(me.body.billing.status, "trial", "ניסיון אוטומטי");
    assert.equal(me.body.billing.payPhone, "0515157166");
    assert.match(me.body.billing.info, /25 ₪ לחודש/);
    const paid = await call(env.app, "POST", "/api/app/billing/paid", {}, token);
    assert.equal(paid.status, 200, JSON.stringify(paid.body));
    assert.equal(paid.body.billing.pending, true);
    assert.equal(claims.length, 1);
    assert.equal(claims[0].claim.source, "app");
    // לחיצה שנייה מיד: אותה בקשה, בלי עוד הודעה למנהל
    await call(env.app, "POST", "/api/app/billing/paid", {}, token);
    assert.equal(claims.length, 1);
    // הסתיים: חיפוש, בקשת נסיעה והפצה חסומים
    clock.t += 40 * 24 * 3600 * 1000;
    me = await call(env.app, "GET", "/api/app/me", null, token);
    assert.equal(me.body.billing.blocked, true);
    const search = await call(env.app, "POST", "/api/app/search", { command: "פנוי שמש" }, token);
    assert.equal(search.status, 402);
    assert.match(search.body.error, /המנוי הסתיים/);
    const claim = await call(env.app, "POST", "/api/app/rides/claim", { id: "x" }, token);
    assert.equal(claim.status, 402);
    // אחרי אישור התשלום: פתוח
    billing.approveClaim(claims[0].claim.id, { by: "test" });
    me = await call(env.app, "GET", "/api/app/me", null, token);
    assert.equal(me.body.billing.blocked, false);
    assert.equal(me.body.billing.status, "active");
  } finally {
    cleanup(env);
  }
});

test("השבוע באפליקציה: התקבלו, ביקשת, ביצעת, הכנסה, הפצות, וכיבוי הסיכום", async () => {
  const pub = createRidePublisher({ getSock: () => null });
  const env = makeApp({ options: { getPublisher: () => pub } });
  try {
    const token = await login(env);
    for (let i = 0; i < 3; i++) env.app.addRide("972501234567", { cleanedText: `שמש ים ${180 + i}`, groupName: "קבוצה" });
    const handle = env.app.addRide("972501234567", { cleanedText: "שמש לבב 250", groupName: "קבוצה" });
    env.app.linkAlert(handle, "alert-w");
    env.app.markRequested("972501234567", "alert-w");
    const done = await call(env.app, "POST", "/api/app/rides/outcome", { id: handle.id, status: "done", price: 250 }, token);
    assert.equal(done.status, 200);
    const week = await call(env.app, "GET", "/api/app/week", null, token);
    assert.equal(week.status, 200, JSON.stringify(week.body));
    assert.deepEqual(week.body.week.rides, { received: 4, requested: 1, done: 1, income: 250, fee: 0, net: 250 });
    assert.equal(week.body.weeklyOff, false);
    assert.ok(week.body.lastWeek.days.length === 7);
    const text = buildWeeklySummaryText(week.body.week);
    assert.match(text, /🚖 הגיעו 4 · ✋ ביקשת 1 · ✅ ביצעת 1/);
    assert.match(text, /💰 הכנסה: 250 ₪/);
    assert.ok(!text.includes("📣"), "בלי הפצות אין שורת הפצות");
    const off = await call(env.app, "POST", "/api/app/week/settings", { off: true }, token);
    assert.equal(off.body.weeklyOff, true);
    assert.equal(env.app.isWeeklyOff("972501234567"), true);
    // הודעות פרטיות: ברירת המחדל רק בזמן חיפוש, ואפשר לבקש תמיד
    let me = await call(env.app, "GET", "/api/app/me", null, token);
    assert.equal(me.body.chatsAnytime, false);
    const anytime = await call(env.app, "POST", "/api/app/chats/settings", { anytime: true }, token);
    assert.equal(anytime.body.chatsAnytime, true);
    me = await call(env.app, "GET", "/api/app/me", null, token);
    assert.equal(me.body.chatsAnytime, true);
    const back = await call(env.app, "POST", "/api/app/chats/settings", { anytime: "yes" }, token);
    assert.equal(back.body.chatsAnytime, false);
  } finally {
    cleanup(env);
  }
});

test("נוסח משלך באפליקציה: התראה ופרסום, תצוגה מקדימה, שגיאה ברורה, חזרה לרגיל", async () => {
  const env = makeApp();
  try {
    const token = await login(env);
    let s = await call(env.app, "GET", "/api/app/style", null, token);
    assert.equal(s.body.style.alert, "");
    assert.match(s.body.style.preview.alert, /^שמש ים 180\nריש לקיש 12\n━+\n📞 \| משה · 052-1234567\n👥 \| נהגי בית שמש$/);
    assert.equal(s.body.style.preview.post, "שמש ים 180\nריש לקיש 12");
    assert.equal(s.body.style.defaults.post, "{נסיעה}");
    assert.equal(s.body.style.samples.post["נסיעה"], "שמש ים 180\nריש לקיש 12");
    assert.equal(s.body.style.samples.alert["קבוצה"], "נהגי בית שמש");
    s = await call(env.app, "POST", "/api/app/style", { alert: "🔔 {נסיעה}" }, token);
    assert.equal(s.body.style.preview.alert, "🔔 שמש ים 180\nריש לקיש 12");
    assert.equal(env.app.getStyle("972501234567").alert, "🔔 {נסיעה}");
    const bad = await call(env.app, "POST", "/api/app/style", { post: "בלי שדה" }, token);
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /\{נסיעה\}/);
    s = await call(env.app, "POST", "/api/app/style", { alert: "" }, token);
    assert.equal(s.body.style.alert, "");
  } finally {
    cleanup(env);
  }
});

test("חסימת סדרן ותחנה: מהאפליקציה ומהבוט, לפי השולח, המספר בנסיעה או השם, וביטול", async () => {
  const env = makeApp();
  const me = "972501234567";
  const ride = (text, extra = {}) => env.app.filterRide(me, { text, groupJid: "1@g.us", ...extra });
  try {
    const token = await login(env);
    // ברירת המחדל: לא חוסם כלום, וגם ב-/me מגיעות רשימות ריקות
    let r = await call(env.app, "GET", "/api/app/me", null, token);
    assert.deepEqual([r.body.filters.blockedDispatchers, r.body.filters.blockedStations], [[], []]);
    assert.equal(env.app.blocksDispatchers(me), false);
    assert.equal(ride("18:00\nשמש ים 180ש\nבאישי", { senderPhone: "972533124778" }), null);
    // מהאפליקציה: מספר בכל כתיב נשמר אחיד
    r = await call(env.app, "POST", "/api/app/filters", { blockedDispatchers: ["053-312-4778"], blockedStations: ["תחנת 8080"] }, token);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.filters.blockedDispatchers, ["972533124778"]);
    assert.equal(env.app.blocksDispatchers(me), true);
    // הנסיעה מהדוגמה: הסדרן שלח בקבוצה, בלי מספר בטקסט
    assert.equal(ride("18:00\nשמש ים 180ש\nנחל מיכה\nבאישי", { senderPhone: "972533124778" }), "סדרן שהנהג חסם");
    // אותה נסיעה מסדרן אחר כן מגיעה
    assert.equal(ride("18:00\nשמש ים 180ש\nנחל מיכה\nבאישי", { senderPhone: "972521111111" }), null);
    // המספר כתוב בנסיעה, או בקישור wa.me
    assert.equal(ride("שמש ים 180ש\nלבקש פה 053-3124778", { senderPhone: "972521111111" }), "סדרן שהנהג חסם");
    assert.equal(ride("ים 120 ☚ wa.me/972533124778?text=x"), "סדרן שהנהג חסם");
    // תחנה: בטקסט (גם עם ניקוד ואימוג'י) או בשם השולח
    assert.equal(ride("עפולה רכסים 180ש\n> 🎩תַּחֲנַת 8080*🎩"), "תחנה שהנהג חסם");
    assert.equal(ride("פ שמש 50", { senderName: "תחנת 8080 הסעות" }), "תחנה שהנהג חסם");
    assert.equal(ride("עפולה רכסים 180ש 80800"), null);
    // "תחנה" / "לתחנת" / "תחנת": אותה תחנה, ושם שנשמר עם אימוג'י נשמר בלעדיו
    assert.equal(ride("תחנה 8080\nשמש ים 50"), "תחנה שהנהג חסם");
    assert.equal(ride("שמש ים לתחנת 8080 50"), "תחנה שהנהג חסם");
    r = await call(env.app, "POST", "/api/app/filters", { blockedStations: ["תחנת 8080", "תחנה מוניות הדר 🎩"] }, token);
    assert.deepEqual(r.body.filters.blockedStations, ["תחנת 8080", "תחנה מוניות הדר"]);
    assert.equal(ride("תחנת מוניות הדר\nשמש ים 50"), "תחנה שהנהג חסם");
    r = await call(env.app, "POST", "/api/app/filters", { blockedStations: ["תחנת 8080"] }, token);
    // נסיעה שכבר ברשימה יורדת ממנה אחרי החסימה
    env.app.addRide(me, { cleanedText: "שמש ים 90\nלבקש 0533124778", groupName: "ק" });
    env.app.addRide(me, { cleanedText: "שמש ים 100\nלבקש 0521111111", groupName: "ק" });
    r = await call(env.app, "GET", "/api/app/rides", null, token);
    assert.deepEqual(r.body.rides.map((x) => x.text), ["שמש ים 100\nלבקש 0521111111"]);
    // מהבוט: חסימה וביטול
    env.app.setDispatcherBlocked(me, "station", "  מאוחדים  ", true);
    assert.deepEqual(env.app.dispatcherBlocksOf(me).stations, ["תחנת 8080", "מאוחדים"]);
    env.app.setDispatcherBlocked(me, "phone", "0533124778", false);
    env.app.setDispatcherBlocked(me, "station", "תחנת 8080", false);
    assert.deepEqual(env.app.dispatcherBlocksOf(me), { phones: [], stations: ["מאוחדים"] });
    assert.equal(ride("שמש ים 180ש", { senderPhone: "972533124778" }), null);
    // ביטול חסימה בכתיב אחר של "תחנה"
    env.app.setDispatcherBlocked(me, "station", "תחנה מוניות הדר", true);
    env.app.setDispatcherBlocked(me, "station", "תחנת מוניות הדר", false);
    assert.deepEqual(env.app.dispatcherBlocksOf(me).stations, ["מאוחדים"]);
    // שם פרטי לא נראה כמו תחנה (הבוט לא חוסם לפיו אוטומטית), תחנה כן
    assert.equal(looksLikeStation("דוד"), false);
    assert.equal(looksLikeStation("יוסי כהן"), false);
    assert.equal(looksLikeStation("מוניות הדר"), true);
    assert.equal(looksLikeStation("תחנת 8080"), true);
    // קלט לא תקין לא נשמר
    r = await call(env.app, "POST", "/api/app/filters", { blockedDispatchers: ["12"] }, token);
    assert.equal(r.status, 400);
    r = await call(env.app, "POST", "/api/app/filters", { blockedStations: ["*"] }, token);
    assert.equal(r.status, 400);
    assert.throws(() => env.app.setDispatcherBlocked(me, "phone", "abc", true), /מספר הסדרן/);
  } finally {
    cleanup(env);
  }
});

test("רשימות באפליקציה: סדר, הוספה, העברה, החזרה, מהירות, חסימה ומועדף ⭐", async () => {
  const pub = createRidePublisher({ getSock: () => null });
  const env = makeApp({ options: { getPublisher: () => pub } });
  const g = (n) => ({ id: `12036300000000${n}@g.us`, name: `קבוצה ${n}` });
  try {
    const token = await login(env);
    await call(env.app, "POST", "/api/app/publish/list", { no: 1, groups: [g(1), g(2)] }, token);
    let r = await call(env.app, "POST", "/api/app/publish/list/add", { no: 1, groups: [g(3), g(4)] }, token);
    assert.equal(r.body.list.groups.length, 4);
    r = await call(env.app, "POST", "/api/app/publish/list/move", { no: 1, id: g(4).id, to: "first" }, token);
    assert.equal(r.body.list.groups[0].id, g(4).id);
    r = await call(env.app, "POST", "/api/app/publish/list/transfer", { no: 1, id: g(2).id, toNo: 2 }, token);
    assert.equal(r.body.lists[1].groups[0].id, g(2).id);
    let state = await call(env.app, "GET", "/api/app/publish", null, token);
    assert.match(state.body.history[0].text, /הועברה/);
    assert.equal(state.body.speeds.length, 3);
    r = await call(env.app, "POST", "/api/app/publish/undo", { id: state.body.history[0].id }, token);
    assert.equal(r.status, 200);
    assert.equal(r.body.lists[1].groups.length, 0);
    r = await call(env.app, "POST", "/api/app/publish/settings", { speed: "fast" }, token);
    assert.equal(r.body.settings.speed, "fast");
    state = await call(env.app, "GET", "/api/app/publish", null, token);
    assert.equal(state.body.limits.maxGroups, 50);
    // חסימה: לא מקבלים ממנה נסיעות, והיא נשארת ברשימת ההפצה
    r = await call(env.app, "POST", "/api/app/publish/block", { id: g(1).id, blocked: true }, token);
    assert.equal(r.body.blocked, true);
    assert.equal(env.app.filterRide("972501234567", { text: "שמש ים", groupJid: g(1).id }), "קבוצה שהנהג כיבה");
    state = await call(env.app, "GET", "/api/app/publish", null, token);
    assert.deepEqual(state.body.blockedGroups, [g(1).id]);
    assert.ok(state.body.lists[0].groups.some((x) => x.id === g(1).id));
    // קבוצה מועדפת: נשמרת בהגדרות הנסיעות, ואפשר לבטל
    r = await call(env.app, "POST", "/api/app/groups/preferred", { id: g(2).id, on: true }, token);
    assert.equal(r.body.preferred, true);
    assert.deepEqual(env.app.preferredGroupsOf("972501234567"), [g(2).id]);
    const me = await call(env.app, "GET", "/api/app/me", null, token);
    assert.deepEqual(me.body.filters.preferredGroups, [g(2).id]);
    r = await call(env.app, "POST", "/api/app/groups/preferred", { id: "bad", on: true }, token);
    assert.equal(r.status, 400);
    r = await call(env.app, "POST", "/api/app/groups/preferred", { id: g(2).id, on: false }, token);
    assert.equal(r.body.preferred, false);
    assert.deepEqual(env.app.preferredGroupsOf("972501234567"), []);
    // סדרן מועדף: נסיעה ממנו מסומנת
    r = await call(env.app, "POST", "/api/app/favorites", { phone: "052-1111111", name: "משה" }, token);
    assert.equal(r.body.favorites[0].phone, "972521111111");
    env.app.addRide("972501234567", { cleanedText: "שמש ים 180", rawText: "שמש ים 180\n052-1111111", groupName: "ק" });
    env.app.addRide("972501234567", { cleanedText: "שמש ים 190", rawText: "שמש ים 190", groupName: "ק", senderPhone: "972530000000" });
    const rides = await call(env.app, "GET", "/api/app/rides", null, token);
    assert.equal(rides.body.rides.find((x) => x.text === "שמש ים 180").favorite, true);
    assert.equal(rides.body.rides.find((x) => x.text === "שמש ים 190").favorite, false);
    const bad = await call(env.app, "POST", "/api/app/favorites", { phone: "123" }, token);
    assert.equal(bad.status, 400);
  } finally {
    cleanup(env);
  }
});

test("סיכום שבועי: שבוע ראשון עד שבת, שבוע ריק לא נשלח, מוני הפצה", () => {
  // חמישי 26.11.2026
  const thu = Date.UTC(2026, 10, 26, 10);
  assert.deepEqual(weekDays(thu), ["2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26"]);
  const prev = weekDays(Date.UTC(2026, 10, 29, 7), { previous: true }); // ראשון בבוקר
  assert.deepEqual([prev[0], prev.at(-1)], ["2026-11-22", "2026-11-28"]);
  assert.equal(rangeText(prev), "22.11–28.11");
  assert.equal(buildWeeklySummaryText({ days: prev }), null);
  const text = buildWeeklySummaryText({ days: prev, rides: { received: 5 }, publish: { published: 2, requesters: 3, given: 1 } });
  assert.match(text, /📣 הפצת 2 · 🙋 מבקשים 3 · 🤝 נתת 1/);
  assert.ok(text.split("\n").length <= 8, "קצר");
  // מוני ההפצה נשמרים גם אחרי שההפצות נמחקות
  let t = Date.UTC(2026, 10, 24, 10);
  const pub = createRidePublisher({ getSock: () => ({ sendMessage: async () => ({ key: { id: "M1" } }) }), now: () => t, sleep: () => new Promise(() => {}) });
  pub.setList("972501234567", 1, [{ id: "1-2@g.us", name: "ק" }]);
  pub.start("972501234567", { text: "שמש ים 180" });
  assert.deepEqual(pub.statsFor("972501234567", weekDays(Date.UTC(2026, 10, 26, 10))), { published: 1, requesters: 0, given: 0, done: 0 });
});

test("buildReport בלי נסיעה ובלי חיפוש", () => {
  const text = buildReport({
    phone: "972501234567", name: "נהג", text: "משהו", ride: null, search: { active: false },
    filters: readFilters(null), device: cleanDeviceInfo(null), telegram: false, at: Date.now(),
  });
  assert.ok(text.includes("אין נסיעה אחרונה"));
  assert.ok(text.includes("אין חיפוש פעיל"));
  assert.ok(text.includes("לא התקבלו הגדרות מהטלפון"));
});

test("הודעת אישור: עותק בטקסט רגיל רק למספר סלולר אמיתי", () => {
  assert.equal(plainApprovalJid("972552779261"), "972552779261@s.whatsapp.net");
  assert.equal(plainApprovalJid("0552779261"), "972552779261@s.whatsapp.net");
  assert.equal(plainApprovalJid("24606119334130"), null);
  assert.equal(plainApprovalJid("24606119334130@lid"), null);
  const text = approvedPlainText({ name: "עזריאל" });
  assert.ok(text.includes("אושרת") && text.includes("חבר אותי"));
});

for (const [name, fn] of tests) {
  try {
    await fn();
    passed++;
    console.log(`✅ ${name}`);
  } catch (err) {
    console.error(`❌ ${name}\n${err.stack}`);
    process.exitCode = 1;
  }
}
console.log(`\n${passed}/${tests.length} עברו`);

// חשבון ההדגמה לבודקים של גוגל: כניסה, נסיעות לדוגמה, והפרדה מלאה מהנהגים.
//   node test-driver-app-demo.mjs
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDriverApp } from "./driver-app.js";
import { withDemoAccount } from "./driver-app-demo.js";
import { open, seal } from "./driver-app-secure.js";

const DEMO = "0500000000";
const CODE = "482913";
const dirs = [];
const tmp = () => { const d = mkdtempSync(path.join(os.tmpdir(), "demo-test-")); dirs.push(d); return d; };
const fail = (err) => { throw err; };

function make(env) {
  const sent = [];
  const real = createDriverApp({
    dir: tmp(),
    isApproved: (p) => p === "972501234567",
    getProfile: () => ({ name: "נהג אמיתי", whatsappLinked: true }),
    isBotOnline: () => true,
    sendCode: async (phone, code) => sent.push({ phone, code }),
    describeRide: () => ({}),
    claimRide: async () => { throw new Error("בקשה אמיתית"); },
    getSearch: () => ({ get: () => ({ active: false }) }),
    onError: fail,
  });
  return { app: withDemoAccount(real, { env, dir: tmp(), sendEveryMs: 20, answerMs: 10, onError: fail }), real, sent };
}

async function call(app, method, url, body, token) {
  const res = new EventEmitter();
  res.setHeader = () => {};
  let payload;
  const done = new Promise((resolve) => { res.end = (text) => { res.writableEnded = true; payload = JSON.parse(text); resolve(); }; });
  await app.handle({ method, url, originalUrl: url, body: body || {}, headers: token ? { authorization: `Bearer ${token}` } : {}, ip: "1.2.3.4" }, res, () => { throw new Error("next"); });
  await done;
  return { status: res.statusCode, body: payload };
}
async function login(app, phone, code) {
  const r = await call(app, "POST", "/api/app/auth/request", { phone });
  const v = await call(app, "POST", "/api/app/auth/verify", { challengeId: r.body.challengeId, code: typeof code === "function" ? code() : code, device: "test" });
  return v;
}

let app; let real; let sent;
({ app, real, sent } = make({}));
assert.equal(app, real, "בלי קוד ב-.env ההדגמה כבויה");
assert.equal((await login(app, DEMO, CODE)).status, 400, "כבוי: אין כניסה");
real.shutdown();
({ app, real } = make({ DEMO_LOGIN_CODE: "123" }));
assert.equal(app, real, "קוד לא תקין: כבוי");
real.shutdown();

({ app, real, sent } = make({ DEMO_LOGIN_CODE: CODE }));
try {
  assert.equal((await login(app, DEMO, "000000")).status, 400, "קוד שגוי");
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(sent, [], "ההדגמה לא שולחת הודעה");
  // בקשה חוזרת מוקדמת מדי נחסמת, כמו אצל נהג
  assert.equal((await call(app, "POST", "/api/app/auth/request", { phone: DEMO })).status, 429);

  // נהג אמיתי: הקוד הקבוע לא עובד אצלו, והקוד האמיתי כן
  assert.equal((await login(app, "0501234567", CODE)).status, sent.at(-1)?.code === CODE ? 200 : 400);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].phone, "972501234567");
} finally {
  app.shutdown();
}

({ app, real, sent } = make({ DEMO_LOGIN_CODE: CODE }));
try {
  const demo = (await login(app, DEMO, CODE)).body.token;
  assert.ok(demo, "כניסה להדגמה");
  const driver = (await login(app, "0501234567", () => sent.at(-1).code)).body.token;
  assert.ok(driver, "כניסה של נהג");

  const get = async (url) => (await call(app, "GET", url, null, demo)).body;
  assert.equal((await get("/api/app/me")).name, "חשבון הדגמה");
  assert.equal((await call(app, "GET", "/api/app/me", null, driver)).body.name, "נהג אמיתי");

  for (const [command, from, to] of [["פנוי בית שמש ירושלים", "בית שמש", "ירושלים"], ["פנוי ירושלים", "ירושלים", "בית שמש"], ["יעד בני ברק", null, "בני ברק"]]) {
    const s = await call(app, "POST", "/api/app/search", { command }, demo);
    assert.equal(s.status, 200, JSON.stringify(s.body));
    assert.equal(s.body.search.active, true);
    const [ride] = (await get("/api/app/rides")).rides;
    if (from) assert.equal(ride.from, from, JSON.stringify(ride));
    assert.equal(ride.to, to, JSON.stringify(ride));
    assert.ok(!/\d{9}/.test(ride.text), "בלי מספרי טלפון");
  }
  // סביב מיקום, זז עם הנהג
  const live = await call(app, "POST", "/api/app/search", { command: "סביב 31.7450,34.9880 5" }, demo);
  assert.equal(live.status, 200, JSON.stringify(live.body));

  const before = (await get("/api/app/rides")).rides.length;
  await new Promise((r) => setTimeout(r, 70));
  const { rides } = await get("/api/app/rides");
  assert.ok(rides.length > before, "נסיעות ממשיכות להגיע");
  const claimed = await call(app, "POST", "/api/app/rides/claim", { id: rides[0].id }, demo);
  assert.equal(claimed.status, 200, JSON.stringify(claimed.body));
  assert.equal(claimed.body.ride.status, "requested");

  // הסדרן לדוגמה מאשר
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(40);
  const mine = (await get("/api/app/rides")).rides.find((r) => r.id === rides[0].id);
  assert.equal(mine.status, "got");
  assert.equal(mine.canChat, true);

  // צ'אטים: מתחברים לבד, פותחים מהנסיעה, שולחים ומקבלים תשובה
  const client = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const started = await call(app, "POST", "/api/app/chat/start", { key: client.publicKey.export({ format: "der", type: "spki" }).toString("base64") }, demo);
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const server = crypto.createPublicKey({ key: Buffer.from(started.body.server, "base64"), format: "der", type: "spki" });
  const key = crypto.createHash("sha256").update("nahagim-chat-v1").update(crypto.diffieHellman({ privateKey: client.privateKey, publicKey: server })).digest();
  await wait(40);
  const chat = async (op, args) => {
    const rid = crypto.randomUUID();
    const r = await call(app, "POST", "/api/app/chat", { box: seal(key, { op, args, rid, ts: Date.now() }, "req") }, demo);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const out = open(key, r.body.box, `res|${crypto.createHash("sha256").update(rid).digest("hex")}`);
    assert.equal(out.status, 200, JSON.stringify(out.body));
    return out.body;
  };
  const { chat: chatId } = await chat("open", { rideId: rides[0].id });
  await chat("send", { chat: chatId, text: "אני בדרך" });
  await wait(40);
  const synced = JSON.stringify(await chat("sync", { chat: chatId }));
  assert.match(synced, /אני בדרך/);
  assert.match(synced, /תשובה אוטומטית/);

  // הפצה: לקבוצות מומצאות, ונהגים לדוגמה מבקשים
  const { groups } = await get("/api/app/groups");
  assert.equal(groups.length, 3);
  const listed = await call(app, "POST", "/api/app/publish/list", { no: 1, groups }, demo);
  assert.equal(listed.status, 200, JSON.stringify(listed.body));
  const job = await call(app, "POST", "/api/app/publish/start", { text: "בית שמש לירושלים 170", list: 1 }, demo);
  assert.equal(job.status, 200, JSON.stringify(job.body));
  await wait(60);
  const state = await get("/api/app/publish");
  assert.equal(state.jobs[0].requesters.length, 2, JSON.stringify(state.jobs[0]));
  const given = await call(app, "POST", "/api/app/publish/give", { id: state.jobs[0].id, n: state.jobs[0].requesters[0].n }, demo);
  assert.equal(given.status, 200, JSON.stringify(given.body));

  const stopped = await call(app, "POST", "/api/app/search/stop", {}, demo);
  assert.equal(stopped.body.search.active, false);
  const count = (await get("/api/app/rides")).rides.length;
  await new Promise((r) => setTimeout(r, 70));
  assert.equal((await get("/api/app/rides")).rides.length, count, "בלי חיפוש אין נסיעות");

  // הנהג האמיתי לא רואה את ההדגמה
  assert.deepEqual((await call(app, "GET", "/api/app/rides", null, driver)).body.rides, []);
  // כל שאר המסכים עונים בלי תקלת שרת
  for (const url of ["/api/app/week", "/api/app/prefs", "/api/app/log", "/api/app/groups", "/api/app/telegram", "/api/app/publish", "/api/app/style", "/api/app/billing", "/api/app/favorites", "/api/app/support", "/api/app/events"]) {
    const r = await call(app, "GET", url, null, demo);
    assert.notEqual(r.status, 500, `${url} ${JSON.stringify(r.body)}`);
    if (r.status !== 200) console.log(`  ${url}: ${r.status} ${r.body.error}`);
  }
} finally {
  app.shutdown();
  for (const d of dirs) for (const x of [d, `${d}-chats`]) rmSync(x, { recursive: true, force: true });
}
console.log("✓ חשבון ההדגמה");

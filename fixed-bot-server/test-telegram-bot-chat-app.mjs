// בדיקות: צ'אט עם בוט של תחנה בטלגרם בתוך הצ'אטים באפליקציה (driver-app-chats.js), בערוץ המוצפן כמו בטלפון
//   node test-telegram-bot-chat-app.mjs
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDriverChats } from "./driver-app-chats.js";
import { open, seal } from "./driver-app-secure.js";

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const PHONE = "972501234567";

function pairChats({ downloadMedia, acceptPrivate, getSentText, telegram, onIncoming }) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "chats-test-"));
  const sock = { user: { id: `${PHONE}:3@s.whatsapp.net` }, ev: new EventEmitter() };
  const chats = createDriverChats({
    dir,
    isActiveDevice: () => true,
    getSession: () => ({ status: "connected", sock }),
    getBotPhone: () => "972500000000",
    getRide: () => null,
    quoteForRide: () => null,
    onError: () => {},
    downloadMedia,
    ...(acceptPrivate ? { acceptPrivate } : {}),
    ...(getSentText ? { getSentText } : {}),
    ...(telegram ? { telegram } : {}),
    ...(onIncoming ? { onIncoming } : {}),
  });
  const device = { id: "dev1", phone: PHONE };
  const client = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const started = chats.start(device, { key: client.publicKey.export({ format: "der", type: "spki" }).toString("base64") });
  const server = crypto.createPublicKey({ key: Buffer.from(started.server, "base64"), format: "der", type: "spki" });
  const key = crypto.createHash("sha256").update("nahagim-chat-v1").update(crypto.diffieHellman({ privateKey: client.privateKey, publicKey: server })).digest();
  const code = crypto.createHmac("sha256", key).update("confirm").digest("hex").slice(0, 16).toUpperCase();
  const at = Math.floor(Date.now() / 1000);
  chats.ingest(sock, { type: "notify", messages: [{ key: { id: "C1", remoteJid: "972500000000@s.whatsapp.net", fromMe: true }, message: { conversation: `אישור צאטים ${code}` }, messageTimestamp: at }] }, PHONE);
  assert.equal(chats.isReady("dev1"), true);

  async function op(name, args = {}) {
    const rid = crypto.randomBytes(12).toString("hex");
    const { box } = await chats.handle(device, { box: seal(key, { op: name, args, rid, ts: Date.now() }, "req") });
    return open(key, box, `res|${crypto.createHash("sha256").update(rid).digest("hex")}`);
  }
  const done = () => {
    chats.shutdown();
    rmSync(dir, { recursive: true, force: true });
  };
  return { chats, sock, op, done, dir };
}

// ---------- צ'אט עם בוט של תחנה בטלגרם ----------

function telegramFake() {
  const calls = [];
  let next = 500;
  return {
    calls,
    send: async (phone, bot, text) => {
      calls.push(["send", phone, bot, text]);
      return { ok: true, id: ++next, at: Date.now() };
    },
    press: async (phone, bot, msgId, r, c) => {
      calls.push(["press", phone, bot, msgId, r, c]);
      return { ok: true, answer: "התקבל" };
    },
    read: async (phone, bot) => calls.push(["read", phone, bot]),
  };
}

test("טלגרם: אחרי ת הצ'אט עם הבוט מופיע עם הצ'אטים, מסומן כטלגרם, והתשובה של הבוט נכנסת עם התראה", async () => {
  const telegram = telegramFake();
  let rings = 0;
  const env = pairChats({ telegram, acceptPrivate: () => false, onIncoming: () => rings++ });
  try {
    // בלי בקשה מהאפליקציה: הודעה מבוט לא נשמרת
    assert.equal(env.chats.telegramEvent(PHONE, { kind: "message", bot: "RiderBot", id: 9, text: "שלום" }), false);
    assert.equal(env.chats.telegramActive(PHONE, "RiderBot"), false);

    assert.equal(env.chats.telegramEvent(PHONE, { kind: "start", bot: "RiderBot", name: "ריידר", id: 10, text: "🚕 ביקשת את הנסיעה (ת)" }), true);
    assert.equal(env.chats.telegramActive(PHONE, "riderbot"), true);
    // גם בלי חיפוש פעיל (acceptPrivate=false): הנהג ביקש עכשיו
    assert.equal(env.chats.telegramEvent(PHONE, { kind: "message", bot: "RiderBot", id: 11, text: "בעוד כמה זמן תגיע?", buttons: [[{ t: "5 דק'", k: "c", r: 0, c: 0 }, { t: "10 דק'", k: "c", r: 0, c: 1 }]] }), true);
    // אותה הודעה שוב (push + סריקה): פעם אחת
    env.chats.telegramEvent(PHONE, { kind: "message", bot: "RiderBot", id: 11, text: "בעוד כמה זמן תגיע?" });
    assert.equal(rings, 1);

    const sync = await env.op("sync", { rev: 0, chat: "tg:riderbot" });
    const row = sync.body.chats.find((c) => c.id === "tg:riderbot");
    assert.equal(row.telegram, true);
    assert.equal(row.name, "✈️ טלגרם · ריידר");
    assert.equal(row.unread, 1);
    const msgs = sync.body.chat.messages;
    assert.deepEqual(msgs.map((m) => [m.me, m.text]), [[true, "🚕 ביקשת את הנסיעה (ת)"], [false, "בעוד כמה זמן תגיע?"]]);
    assert.equal(msgs[1].buttons[0].length, 2);
  } finally {
    env.done();
  }
});

test("טלגרם: הנהג עונה מהאפליקציה, ונשלח רק מה שהוא כתב או לחץ", async () => {
  const telegram = telegramFake();
  const env = pairChats({ telegram });
  try {
    env.chats.telegramEvent(PHONE, { kind: "start", bot: "RiderBot", id: 10 });
    env.chats.telegramEvent(PHONE, { kind: "message", bot: "RiderBot", id: 11, text: "זמן?", buttons: [[{ t: "5 דק'", k: "c", r: 0, c: 0 }]] });
    assert.equal(telegram.calls.length, 0, "שום דבר לא נשלח לבד");

    const sent = await env.op("send", { chat: "tg:riderbot", text: "7 דקות" });
    assert.equal(sent.status, 200, JSON.stringify(sent.body));
    assert.deepEqual(telegram.calls[0], ["send", PHONE, "riderbot", "7"]);

    const pressed = await env.op("tgPress", { chat: "tg:riderbot", id: "t11", r: 0, c: 0 });
    assert.equal(pressed.status, 200, JSON.stringify(pressed.body));
    assert.equal(pressed.body.answer, "התקבל");
    assert.deepEqual(telegram.calls[1], ["press", PHONE, "riderbot", 11, 0, 0]);
    // כפתור שלא קיים בהודעה: לא נשלח
    assert.equal((await env.op("tgPress", { chat: "tg:riderbot", id: "t11", r: 3, c: 0 })).status, 404);

    const sync = await env.op("sync", { rev: 0, chat: "tg:riderbot" });
    const mine = sync.body.chat.messages.filter((m) => m.me).map((m) => m.text);
    assert.deepEqual(mine, ["🚕 ביקשת את הנסיעה", "7"]);

    env.chats.telegramEvent(PHONE, { kind: "message", bot: "RiderBot", id: 12, text: "✅ הנסיעה שלך" });
    await env.op("read", { chat: "tg:riderbot" });
    assert.deepEqual(telegram.calls.at(-1), ["read", PHONE, "riderbot"]);
    // צ'אט טלגרם שלא קיים: לא נשלח לשום מקום
    assert.equal((await env.op("send", { chat: "tg:otherbot", text: "5" })).status, 404);
  } finally {
    env.done();
  }
});

test("טלגרם: הבוט עדכן את ההודעה (עברה לנהג אחר): מוצג מיד עם התראה", async () => {
  let rings = 0;
  const env = pairChats({ telegram: telegramFake(), onIncoming: () => rings++ });
  try {
    env.chats.telegramEvent(PHONE, { kind: "start", bot: "RiderBot", id: 10 });
    env.chats.telegramEvent(PHONE, { kind: "message", bot: "RiderBot", id: 11, text: "זמן?", buttons: [[{ t: "5", k: "c", r: 0, c: 0 }]] });
    await env.op("read", { chat: "tg:riderbot" });
    assert.equal(env.chats.telegramEvent(PHONE, { kind: "edit", bot: "RiderBot", id: 11, text: "❌ הנסיעה עברה לנהג אחר" }), true);
    assert.equal(rings, 2);
    const sync = await env.op("sync", { rev: 0, chat: "tg:riderbot" });
    const last = sync.body.chat.messages.at(-1);
    assert.equal(last.text, "❌ הנסיעה עברה לנהג אחר");
    assert.equal(last.buttons, undefined, "הכפתורים ירדו כמו בטלגרם");
    assert.equal(sync.body.chats[0].unread, 1);
    // הסדרן אישר: קישור וואטסאפ נשמר בהודעה
    env.chats.telegramEvent(PHONE, { kind: "message", bot: "RiderBot", id: 20, text: "✅ הסדרן התחיל איתך שיחה בפרטי", wa: "972521112222" });
    env.chats.telegramEvent(PHONE, { kind: "message", bot: "RiderBot", id: 21, text: "x", wa: "abc" });
    const after = await env.op("sync", { rev: 0, chat: "tg:riderbot" });
    assert.equal(after.body.chat.messages.find((m) => m.id === "t20").wa, "972521112222");
    assert.equal(after.body.chat.messages.find((m) => m.id === "t21").wa, undefined);
    // הצ'אט עם הסדרן כבר קיים (ריק), כדי ש"לצ'אט עם הסדרן" יפתח אותו באפליקציה
    const disp = after.body.chats.find((c) => c.phone === "972521112222");
    assert.ok(disp, "נפתח צ'אט עם הסדרן");
    assert.match(disp.name, /הסדרן/);
    env.chats.telegramEvent(PHONE, { kind: "message", bot: "RiderBot", id: 22, text: "אישר", wa: "0521113333" });
    const local = (await env.op("sync", { rev: 0 })).body.chats.find((c) => c.phone === "972521113333");
    assert.ok(local, "מספר מקומי (05x) הופך למזהה של וואטסאפ");
    // הכפתור של הבוט לוואטסאפ של הסדרן יורד (במקומו "לצ'אט עם הסדרן" שנפתח באפליקציה). כפתורים אחרים נשארים
    env.chats.telegramEvent(PHONE, { kind: "message", bot: "RiderBot", id: 23, text: "הסדרן אישר", wa: "972521114444",
      buttons: [[{ t: "💬 צ'אט עם הסדרן", k: "u", u: "https://wa.me/972521114444", r: 0, c: 0 }], [{ t: "🚀 שדרג", k: "u", u: "https://example.com/x", r: 1, c: 0 }]] });
    const t23 = (await env.op("sync", { rev: 0, chat: "tg:riderbot" })).body.chat.messages.find((m) => m.id === "t23");
    assert.deepEqual(t23.buttons.flat().map((b) => b.t), ["🚀 שדרג"]);
    assert.equal(t23.wa, "972521114444");
    // עריכה של הודעה שלא שמורה: כלום
    assert.equal(env.chats.telegramEvent(PHONE, { kind: "edit", bot: "RiderBot", id: 99, text: "x" }), false);
  } finally {
    env.done();
  }
});

test("טלגרם: \"תן\" בפרטי לסדרן בקבוצת טלגרם פותח צ'אט איתו, והתשובה שלו נכנסת", async () => {
  const telegram = telegramFake();
  const env = pairChats({ telegram, acceptPrivate: () => false });
  try {
    assert.equal(env.chats.telegramEvent(PHONE, { kind: "start", bot: "u4242", name: "יוסי סדרן", id: 900, text: "תן\n\nרמה ג לרמה א" }), true);
    assert.equal(env.chats.telegramActive(PHONE, "u4242"), true);
    env.chats.telegramEvent(PHONE, { kind: "message", bot: "u4242", id: 901, text: "סגור, תגיע" });
    const sync = await env.op("sync", { rev: 0, chat: "tg:u4242" });
    const row = sync.body.chats[0];
    assert.deepEqual([row.telegram, row.tgUser, row.bot, row.name], [true, "4242", undefined, "✈️ טלגרם · יוסי סדרן"]);
    assert.equal((await env.op("send", { chat: "tg:u4242", text: "5 דקות" })).status, 200);
    assert.deepEqual(telegram.calls.at(-1), ["send", PHONE, "u4242", "5"]);
  } finally {
    env.done();
  }
});

test("טלגרם: פתיחה מ-/start או בלי מזהה (לחיצה על כפתור בקבוצה)", async () => {
  const env = pairChats({ telegram: telegramFake() });
  try {
    assert.equal(env.chats.telegramEvent(PHONE, { kind: "start", bot: "riderbot_il_bot", id: 5, text: "/start r_1" }), true);
    assert.equal(env.chats.telegramEvent(PHONE, { kind: "start", bot: "otherbot", at: 1000, text: "🚕 לחצת" }), true);
    const sync = await env.op("sync", { rev: 0, chat: "tg:riderbot_il_bot" });
    assert.equal(sync.body.chat.messages[0].text, "🚕 ביקשת את הנסיעה");
    assert.ok(sync.body.chats.some((c) => c.id === "tg:otherbot"));
  } finally {
    env.done();
  }
});

test("הסתרת צ'אט מההגדרות: וואטסאפ וטלגרם לא מגיעים לאפליקציה בכלל, ואפשר להחזיר", async () => {
  let rings = 0;
  const env = pairChats({ telegram: telegramFake(), acceptPrivate: () => true, onIncoming: () => rings++ });
  try {
    const at = Math.floor(Date.now() / 1000);
    const wa = (id, text) => env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id, remoteJid: "972500000000@s.whatsapp.net", fromMe: false }, message: { conversation: text }, messageTimestamp: at }] }, PHONE);
    wa("W1", "נסיעה: שמש ים 70");
    assert.ok((await env.op("sync", { rev: 0 })).body.chats.some((c) => c.id === "972500000000@s.whatsapp.net"));
    env.chats.telegramEvent(PHONE, { kind: "message", bot: "u777", name: "בוט נסיעות", id: 5, text: "נסיעה חדשה" });

    const hidWa = await env.op("hideChat", { chat: "972500000000@s.whatsapp.net", name: "הבוט" });
    assert.equal(hidWa.status, 200, JSON.stringify(hidWa.body));
    await env.op("hideChat", { chat: "tg:u777" });
    const ringsBefore = rings;
    wa("W2", "עוד נסיעה");
    assert.equal(env.chats.telegramEvent(PHONE, { kind: "message", bot: "u777", id: 6, text: "עוד נסיעה" }), false);
    assert.equal(rings, ringsBefore, "בלי התראה מצ'אט מוסתר");
    let sync = await env.op("sync", { rev: 0 });
    assert.ok(!sync.body.chats.some((c) => c.id === "972500000000@s.whatsapp.net" || c.id === "tg:u777"));
    assert.deepEqual(sync.body.hidden.map((x) => [x.id, x.name]).sort(), [["972500000000@s.whatsapp.net", "הבוט"], ["tg:u777", "בוט נסיעות"]]);

    // הנהג ביקש נסיעה מבוט מוסתר: השיחה הזו כן מוצגת
    await env.op("hideChat", { chat: "tg:riderbot", name: "ריידר" });
    assert.equal(env.chats.telegramEvent(PHONE, { kind: "start", bot: "RiderBot", id: 10 }), true);
    assert.equal(env.chats.telegramEvent(PHONE, { kind: "message", bot: "RiderBot", id: 11, text: "זמן?" }), true);

    // החזרה
    await env.op("hideChat", { chat: "972500000000@s.whatsapp.net", on: false });
    wa("W3", "נסיעה שלישית");
    sync = await env.op("sync", { rev: 0 });
    assert.ok(sync.body.chats.some((c) => c.id === "972500000000@s.whatsapp.net"));
    assert.equal((await env.op("hideChat", { chat: "../x" })).status, 400);
  } finally {
    env.done();
  }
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

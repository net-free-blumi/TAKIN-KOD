// בדיקות לצ'אטים באפליקציה: תמונות, סרטונים ומדבקות בערוץ המוצפן, ומספר מהסדרן כאישור נסיעה.
//   node test-driver-app-chats.mjs
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { MEDIA_PART, createDriverChats, describeMedia, mediaMessageOf, uploadContent, waButtons } from "./driver-app-chats.js";
import { open, seal } from "./driver-app-secure.js";
import { createDriverApp } from "./driver-app.js";
import { describeRoute } from "./driver-app-route.js";
import { dispatcherApprovedCard } from "./bot-ui.js";

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const PHONE = "972501234567";
const DISPATCHER = "972521112222";

const image = (extra = {}) => ({
  imageMessage: {
    url: "https://mmg.whatsapp.net/x", directPath: "/v/t62/x", mimetype: "image/jpeg",
    mediaKey: new Uint8Array([1, 2, 3]), fileEncSha256: new Uint8Array([4]), fileSha256: new Uint8Array([5]),
    fileLength: 1234, width: 800, height: 600, jpegThumbnail: new Uint8Array([9, 9, 9]), ...extra,
  },
});

test("תמונה: מה מוצג, ומה צריך להורדה", () => {
  const found = describeMedia(image({ caption: "הכתובת" }));
  assert.deepEqual(found.show, { kind: "image", mime: "image/jpeg", w: 800, h: 600, size: 1234, thumb: "CQkJ", caption: "הכתובת" });
  assert.equal(found.src.field, "imageMessage");
  assert.equal(found.src.mediaKey, "AQID");
  // חזרה לצורה ש-Baileys מוריד ממנה
  const back = mediaMessageOf(found.src);
  assert.deepEqual([...back.imageMessage.mediaKey], [1, 2, 3]);
  assert.equal(back.imageMessage.directPath, "/v/t62/x");
});

test("מדבקה, סרטון, ומה לא מוצג", () => {
  const sticker = describeMedia({ stickerMessage: { url: "u", directPath: "/d", mimetype: "image/webp", mediaKey: new Uint8Array([1]), isAnimated: true, width: 512, height: 512 } });
  assert.equal(sticker.show.kind, "sticker");
  assert.equal(sticker.show.animated, true);
  assert.equal(sticker.show.thumb, undefined);
  const video = describeMedia({ ephemeralMessage: { message: { videoMessage: { url: "u", directPath: "/d", mimetype: "video/mp4", mediaKey: new Uint8Array([1]), seconds: 12, fileLength: { toNumber: () => 5000 } } } } });
  assert.deepEqual([video.show.kind, video.show.seconds, video.show.size], ["video", 12, 5000]);
  // Lottie, בלי מפתח, טקסט: אין מדיה
  assert.equal(describeMedia({ stickerMessage: { url: "u", mediaKey: new Uint8Array([1]), mimetype: "application/was", isLottie: true } }), null);
  assert.equal(describeMedia({ imageMessage: { url: "u" } }), null);
  assert.equal(describeMedia({ conversation: "שלום" }), null);
});

// ---------- הערוץ המוצפן, כמו בטלפון ----------

function pairChats({ downloadMedia, acceptPrivate, getSentText }) {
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

test("תמונה מגיעה לטלפון בחלקים, מוצפנת, ומורדת פעם אחת", async () => {
  const file = crypto.randomBytes(MEDIA_PART * 2 + 100);
  let downloads = 0;
  let given;
  const env = pairChats({
    downloadMedia: async (sock, key, src) => {
      downloads++;
      given = { key, src };
      await new Promise((r) => setTimeout(r, 20));
      return file;
    },
  });
  try {
    const jid = `${DISPATCHER}@s.whatsapp.net`;
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "IMG1", remoteJid: jid, fromMe: false }, message: image({ fileLength: file.length }), pushName: "סדרן", messageTimestamp: Math.floor(Date.now() / 1000) }] }, PHONE);
    const sync = await env.op("sync", { rev: 0, chat: jid });
    assert.equal(sync.status, 200);
    const msg = sync.body.chat.messages[0];
    assert.equal(msg.media.kind, "image");
    assert.equal(msg.media.thumb, "CQkJ");
    assert.equal(msg.src, undefined, "פרטי ההורדה לא יוצאים לטלפון");
    assert.equal(msg.jid, undefined);

    // שני חלקים במקביל: הורדה אחת
    const [p0, p1] = await Promise.all([env.op("media", { chat: jid, id: "IMG1", part: 0 }), env.op("media", { chat: jid, id: "IMG1", part: 1 })]);
    assert.equal(p0.status, 200, JSON.stringify(p0.body));
    assert.equal(p0.body.parts, 3);
    assert.equal(p0.body.mime, "image/jpeg");
    const p2 = await env.op("media", { chat: jid, id: "IMG1", part: 2 });
    assert.equal(downloads, 1);
    // החלקים מתחברים כ-base64 אחד (חלק = כפולה של 3)
    const joined = Buffer.from(p0.body.data + p1.body.data + p2.body.data, "base64");
    assert.ok(joined.equals(file));
    assert.equal(given.key.id, "IMG1");
    assert.equal(given.src.field, "imageMessage");

    const bad = await env.op("media", { chat: jid, id: "IMG1", part: 3 });
    assert.equal(bad.status, 400);
    const missing = await env.op("media", { chat: jid, id: "NOPE", part: 0 });
    assert.equal(missing.status, 404);
    const other = await env.op("media", { chat: "972529999999@s.whatsapp.net", id: "IMG1", part: 0 });
    assert.equal(other.status, 404, "רק מצ'אט של הנהג");

    // נשמר בדיסק בלי התוכן עצמו
    env.chats.shutdown();
    const saved = readFileSync(path.join(env.dir, `chats-${PHONE}.json`), "utf8");
    assert.ok(saved.includes("IMG1"));
    assert.ok(!saved.includes(file.subarray(0, 30).toString("base64")));
  } finally {
    env.done();
  }
});

test("הורדה שנכשלה: שגיאה ברורה, ונסיון נוסף מוריד שוב", async () => {
  let calls = 0;
  const env = pairChats({
    downloadMedia: async () => {
      calls++;
      if (calls === 1) throw new Error("410 gone");
      return Buffer.from("ok");
    },
  });
  try {
    const jid = `${DISPATCHER}@s.whatsapp.net`;
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "V1", remoteJid: jid }, message: { videoMessage: { url: "u", directPath: "/d", mimetype: "video/mp4", mediaKey: new Uint8Array([1]) } }, messageTimestamp: Math.floor(Date.now() / 1000) }] }, PHONE);
    const first = await env.op("media", { chat: jid, id: "V1", part: 0 });
    assert.equal(first.status, 502);
    assert.match(first.body.error, /וואטסאפ/);
    const second = await env.op("media", { chat: jid, id: "V1", part: 0 });
    assert.equal(second.status, 200);
    assert.equal(Buffer.from(second.body.data, "base64").toString(), "ok");
  } finally {
    env.done();
  }
});

test("סרטון גדול מדי: לא מורידים בכלל", async () => {
  let calls = 0;
  const env = pairChats({ downloadMedia: async () => { calls++; return Buffer.from("x"); } });
  try {
    const jid = `${DISPATCHER}@s.whatsapp.net`;
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "BIG", remoteJid: jid }, message: { videoMessage: { url: "u", directPath: "/d", mediaKey: new Uint8Array([1]), fileLength: 500 * 1024 * 1024 } }, messageTimestamp: Math.floor(Date.now() / 1000) }] }, PHONE);
    const r = await env.op("media", { chat: jid, id: "BIG", part: 0 });
    assert.equal(r.status, 413);
    assert.equal(calls, 0);
  } finally {
    env.done();
  }
});

test("הודעה שנמחקה: המדיה נמחקת איתה", async () => {
  const env = pairChats({ downloadMedia: async () => Buffer.from("x") });
  try {
    const jid = `${DISPATCHER}@s.whatsapp.net`;
    const at = Math.floor(Date.now() / 1000);
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "S1", remoteJid: jid }, message: { stickerMessage: { url: "u", directPath: "/d", mimetype: "image/webp", mediaKey: new Uint8Array([1]) } }, messageTimestamp: at }] }, PHONE);
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "S2", remoteJid: jid }, message: { protocolMessage: { type: 0, key: { id: "S1" } } }, messageTimestamp: at }] }, PHONE);
    const sync = await env.op("sync", { rev: 0, chat: jid });
    const msg = sync.body.chat.messages.find((m) => m.id === "S1");
    assert.equal(msg.text, "ההודעה נמחקה");
    assert.equal(msg.media, undefined);
    const r = await env.op("media", { chat: jid, id: "S1", part: 0 });
    assert.equal(r.status, 404);
  } finally {
    env.done();
  }
});

test("קבצים מהטלפון: תמונה, סרטון וקובץ נשלחים בחלקים מהוואטסאפ של הנהג", async () => {
  const env = pairChats({ downloadMedia: async () => { throw new Error("לא אמור להוריד"); } });
  const sent = [];
  env.sock.sendMessage = async (jid, content) => {
    sent.push({ jid, content });
    const id = `OUT${sent.length}`;
    const message = content.image
      ? { imageMessage: { url: "u", directPath: "/d", mimetype: content.mimetype, mediaKey: new Uint8Array([1]), fileLength: content.image.length, caption: content.caption } }
      : content.document ? { documentMessage: { fileName: content.fileName, mimetype: content.mimetype } } : { conversation: "x" };
    return { key: { id, remoteJid: jid, fromMe: true }, message };
  };
  try {
    const jid = `${DISPATCHER}@s.whatsapp.net`;
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "T1", remoteJid: jid }, message: { conversation: "שלח תמונה" }, messageTimestamp: Math.floor(Date.now() / 1000) }] }, PHONE);
    const file = crypto.randomBytes(MEDIA_PART + 500);
    const parts = [file.subarray(0, MEDIA_PART), file.subarray(MEDIA_PART)];
    const r0 = await env.op("upload", { chat: jid, upload: "up-123456", part: 0, parts: 2, mime: "image/jpeg", name: "a.jpg", caption: "הכתובת", data: parts[0].toString("base64") });
    assert.deepEqual(r0.body, { received: 0 });
    assert.equal(sent.length, 0, "לא נשלח לפני החלק האחרון");
    const r1 = await env.op("upload", { chat: jid, upload: "up-123456", part: 1, parts: 2, mime: "image/jpeg", name: "a.jpg", caption: "הכתובת", data: parts[1].toString("base64") });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    assert.equal(sent.length, 1);
    assert.ok(sent[0].content.image.equals(file));
    assert.equal(sent[0].content.caption, "הכתובת");
    // מוצג מיד אצל הנהג, בלי הורדה מוואטסאפ
    const sync = await env.op("sync", { rev: 0, chat: jid });
    const mine = sync.body.chat.messages.find((m) => m.id === "OUT1");
    assert.equal(mine.me, true);
    assert.equal(mine.media.kind, "image");
    const back = await env.op("media", { chat: jid, id: "OUT1", part: 1 });
    assert.equal(back.status, 200);

    // קובץ: נשלח כמסמך עם השם שלו
    const pdf = await env.op("upload", { chat: jid, upload: "up-pdf-0001", part: 0, parts: 1, mime: "application/pdf", name: "../קבלה.pdf", data: Buffer.from("%PDF").toString("base64") });
    assert.equal(pdf.status, 200);
    assert.equal(sent[1].content.fileName, ".._קבלה.pdf");
    assert.equal(sent[1].content.mimetype, "application/pdf");

    // חלק לא לפי הסדר, גדול מדי, צ'אט זר
    const skip = await env.op("upload", { chat: jid, upload: "up-skip-01", part: 1, parts: 2, data: "AA==" });
    assert.equal(skip.status, 409);
    const huge = await env.op("upload", { chat: jid, upload: "up-huge-01", part: 0, parts: 40, data: "AA==" });
    assert.equal(huge.status, 413);
    const stranger = await env.op("upload", { chat: "972529999999@s.whatsapp.net", upload: "up-strange", part: 0, parts: 1, data: "AA==" });
    assert.equal(stranger.status, 404);
    assert.equal(sent.length, 2);
  } finally {
    env.done();
  }
});

test("סוג הקובץ בוואטסאפ", () => {
  const b = Buffer.from("x");
  assert.ok(uploadContent(b, { mime: "image/png" }).image);
  assert.ok(uploadContent(b, { mime: "video/mp4", caption: " " }).video);
  assert.equal(uploadContent(b, { mime: "video/mp4", caption: " " }).caption, undefined);
  assert.ok(uploadContent(b, { mime: "image/heic", name: "x.heic" }).document, "פורמט שוואטסאפ לא מציג כתמונה: כקובץ");
  assert.equal(uploadContent(b, { mime: "bad mime!" }).mimetype, "application/octet-stream");
  // הקלטה מהאפליקציה: הודעה קולית. משהו שהוא לא Ogg נשלח כמו שהוא
  const voice = uploadContent(b, { mime: "audio/ogg", voice: true });
  assert.equal(voice.audio, b);
  assert.equal(voice.ptt, true);
  assert.equal(voice.mimetype, "audio/ogg; codecs=opus");
  assert.equal(uploadContent(b, { mime: "audio/mp4", voice: true }).mimetype, "audio/mp4");
  assert.ok(uploadContent(b, { mime: "audio/ogg", name: "a.ogg" }).document, "קובץ שמע שנבחר מהטלפון: כקובץ");
});

// Ogg/Opus כמו ש-MediaRecorder של אנדרואיד כותב: חבילה אחת בכל עמוד, וזמן ההתחלה במקום זמן הסוף
function androidOgg(packets) {
  const crcTable = Array.from({ length: 256 }, (_, i) => {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
    return r >>> 0;
  });
  const crc = (buf) => { let c = 0; for (const x of buf) c = ((c << 8) ^ crcTable[((c >>> 24) ^ x) & 0xff]) >>> 0; return c; };
  const head = Buffer.alloc(19);
  head.write("OpusHead", 0, "latin1"); head[8] = 1; head[9] = 1; head.writeUInt16LE(312, 10); head.writeUInt32LE(48000, 12);
  const tags = Buffer.concat([Buffer.from("OpusTags"), Buffer.from([7, 0, 0, 0]), Buffer.from("android"), Buffer.alloc(4)]);
  const all = [head, tags, ...packets];
  return Buffer.concat(all.map((p, i) => {
    const lacing = [];
    for (let left = p.length; ; left -= 255) { lacing.push(Math.min(left, 255)); if (left < 255) break; }
    const h = Buffer.alloc(27);
    h.write("OggS", 0, "latin1"); h[5] = i === 0 ? 2 : 0;
    h.writeBigInt64LE(BigInt(i < 2 ? 0 : (i - 2) * 960), 6);
    h.writeUInt32LE(0x1234, 14); h.writeUInt32LE(i, 18); h[26] = lacing.length;
    const page = Buffer.concat([h, Buffer.from(lacing), p]);
    page.writeUInt32LE(crc(page), 22);
    return page;
  }));
}

function oggPages(buf) {
  const pages = [];
  for (let o = 0; o < buf.length;) {
    assert.equal(buf.toString("latin1", o, o + 4), "OggS");
    const segs = buf[o + 26];
    const lacing = [...buf.subarray(o + 27, o + 27 + segs)];
    const len = lacing.reduce((a, b) => a + b, 0);
    pages.push({ flags: buf[o + 5], granule: Number(buf.readBigInt64LE(o + 6)), seq: buf.readUInt32LE(o + 18), lacing, body: buf.subarray(o + 27 + segs, o + 27 + segs + len) });
    o += 27 + segs + len;
  }
  return pages;
}

test("הודעה קולית מהאפליקציה נארזת מחדש כמו של וואטסאפ, בלי לשנות את הקול", async () => {
  // 150 חבילות של 20ms (TOC 0x78), כולל אחת של 255 בדיוק ואחת ארוכה, לבדוק את חלוקת המקטעים
  const packets = Array.from({ length: 150 }, (_, i) => {
    const size = i === 7 ? 255 : i === 9 ? 600 : 40 + (i % 50);
    const p = crypto.randomBytes(size);
    p[0] = 0x78;
    return p;
  });
  const input = androidOgg(packets);
  assert.equal(oggPages(input).length, 152, "כמו באנדרואיד: עמוד לכל חבילה");

  const content = uploadContent(input, { mime: "audio/ogg", voice: true, waveform: Buffer.from([0, 50, 100, 250]).toString("base64") });
  assert.equal(content.ptt, true);
  assert.equal(content.mimetype, "audio/ogg; codecs=opus");
  assert.equal(content.seconds, 3, "150 × 20ms = 3 שניות");
  assert.deepEqual([...content.waveform], [0, 50, 100, 100], "עוצמה עד 100");

  const pages = oggPages(content.audio);
  assert.ok(pages.length <= 6, `עמודים גדולים (${pages.length})`);
  assert.equal(pages[0].flags, 2, "BOS");
  assert.equal(pages.at(-1).flags, 4, "EOS בסוף");
  assert.equal(pages.at(-1).granule, 150 * 960, "הזמן בסוף העמוד האחרון = כל הקול");
  pages.forEach((p, i) => assert.equal(p.seq, i));
  // אותן חבילות בדיוק, באותו סדר
  const out = [];
  let cur = [];
  for (const p of pages) {
    let at = 0;
    for (const l of p.lacing) {
      cur.push(p.body.subarray(at, at + l));
      at += l;
      if (l < 255) { out.push(Buffer.concat(cur)); cur = []; }
    }
  }
  assert.equal(out.length, 152);
  packets.forEach((p, i) => assert.ok(out[i + 2].equals(p), `חבילה ${i}`));
  // קורא שמע אמיתי מוצא את האורך (במקור של אנדרואיד הוא לא מוצא)
  const { parseBuffer } = await import("music-metadata");
  const meta = await parseBuffer(content.audio, { mimeType: "audio/ogg" });
  assert.equal(meta.format.codec, "Opus");
  assert.ok(Math.abs(meta.format.duration - (150 * 960 - 312) / 48000) < 0.01, String(meta.format.duration));
  assert.ok(!(await parseBuffer(input, { mimeType: "audio/ogg" })).format.duration, "המקור: בלי אורך");

  // פסי עוצמה מהודעה קולית שהגיעה
  const shown = describeMedia({ audioMessage: { directPath: "/v/a", mediaKey: Buffer.alloc(32, 1), ptt: true, waveform: Uint8Array.from([1, 2, 3]) } });
  assert.equal(shown.show.wave, Buffer.from([1, 2, 3]).toString("base64"));
});

test("מדבקה עם url מזויף: ההורדה הולכת לשרת המדיה האמיתי", () => {
  const key = Buffer.alloc(32, 7);
  const sticker = describeMedia({ stickerMessage: { url: "https://a.whatsapp.net", directPath: "/v/t62.15575-24/1_2", mediaKey: key, mimetype: "image/webp" } });
  assert.equal(sticker.src.url, undefined);
  assert.equal(mediaMessageOf(sticker.src).stickerMessage.url, undefined);
  // מה שכבר נשמר בשרת עם הכתובת המזויפת מתוקן בהורדה
  assert.equal(mediaMessageOf({ ...sticker.src, url: "https://a.whatsapp.net" }).stickerMessage.url, undefined);
  const image = describeMedia({ imageMessage: { url: "https://mmg.whatsapp.net/v/t62.7118-24/x?a=1", directPath: "/v/x", mediaKey: key } });
  assert.equal(image.src.url, "https://mmg.whatsapp.net/v/t62.7118-24/x?a=1");
});

test("הודעה קולית: מוצגת ואפשר להשמיע", () => {
  const ptt = describeMedia({ audioMessage: { directPath: "/v/a", mediaKey: Buffer.alloc(32, 1), mimetype: "audio/ogg; codecs=opus", seconds: 7, ptt: true } });
  assert.deepEqual(ptt.show, { kind: "audio", mime: "audio/ogg", seconds: 7, voice: true });
  assert.equal(ptt.src.field, "audioMessage");
  const song = describeMedia({ audioMessage: { directPath: "/v/a", mediaKey: Buffer.alloc(32, 1), mimetype: "audio/mpeg" } });
  assert.equal(song.show.voice, undefined);
});

// ---------- מספר מהסדרן אחרי שביקשת = קיבלת ----------

function makeApp() {
  const dir = mkdtempSync(path.join(os.tmpdir(), "driver-app-appr-"));
  const codes = [];
  const approvedSent = [];
  const app = createDriverApp({
    onApproved: async (phone, ride) => approvedSent.push({ phone, ride }),
    dir,
    isApproved: () => true,
    getProfile: () => ({ name: "נהג", whatsappLinked: true }),
    isBotOnline: () => true,
    sendCode: async (phone, code) => codes.push(code),
    describeRide: (data) => ({ text: data.cleanedText, ...describeRoute(data.cleanedText), group: data.groupName, contact: data.contact, dispatcher: "סדרן" }),
    claimRide: async () => ({ success: true }),
    getSearch: () => ({ get: () => ({ active: true, searches: [] }) }),
    describeSearch: (s) => s.mode,
    onError: (err) => { throw err; },
  });
  return { app, dir, codes, approvedSent };
}

async function call(app, method, url, body, token) {
  const res = new EventEmitter();
  res.setHeader = () => {};
  res.off = res.removeListener;
  let payload;
  const done = new Promise((resolve) => {
    res.end = (text) => {
      payload = JSON.parse(text);
      resolve();
    };
  });
  await app.handle({ method, url, originalUrl: url, body: body || {}, headers: token ? { authorization: `Bearer ${token}` } : {}, ip: "1.2.3.4" }, res, () => { throw new Error("next"); });
  await done;
  return { status: res.statusCode, body: payload };
}

async function requestedRide(env) {
  const r1 = await call(env.app, "POST", "/api/app/auth/request", { phone: "0501234567" });
  const r2 = await call(env.app, "POST", "/api/app/auth/verify", { challengeId: r1.body.challengeId, code: env.codes.at(-1), device: "test" });
  const token = r2.body.token;
  const handle = env.app.addRide(PHONE, { cleanedText: "שמש ים 180", groupName: "קבוצה", contact: DISPATCHER });
  env.app.linkAlert(handle, "alert-1");
  env.app.markRequested(PHONE, "alert-1");
  const first = await call(env.app, "GET", "/api/app/events?after=0&appr=0", null, token);
  return { token, id: handle.id, cursor: first.body.cursor };
}

const fromDispatcher = (message, id = "D1") => ({ type: "notify", messages: [{ key: { id, remoteJid: `${DISPATCHER}@s.whatsapp.net`, fromMe: false }, message }] });

test("הסדרן שלח מספר של לקוח אחרי שביקשת: קיבלת, עם התראה", async () => {
  const env = makeApp();
  try {
    const { token, cursor } = await requestedRide(env);
    env.app.ingestChats({ user: { id: `${PHONE}@s.whatsapp.net` } }, fromDispatcher({ conversation: "תתקשר ללקוח 054-123-4567 הוא מחכה" }), PHONE);
    const events = await call(env.app, "GET", `/api/app/events?after=${cursor}&appr=1`, null, token);
    assert.equal(events.body.approvals.length, 1);
    assert.equal(events.body.approvals[0].by, "phone");
    const mine = await call(env.app, "GET", "/api/app/rides?view=mine", null, token);
    assert.equal(mine.body.rides[0].status, "got");
    assert.equal(mine.body.rides[0].approvedBy, "phone");
    // גם הודעה בבוט בוואטסאפ, פעם אחת
    await new Promise((r) => setImmediate(r));
    assert.equal(env.approvedSent.length, 1);
    assert.equal(env.approvedSent[0].phone, PHONE);
    assert.equal(env.approvedSent[0].ride.contact, DISPATCHER);
    assert.equal(env.approvedSent[0].ride.by, "phone");
    const card = dispatcherApprovedCard({ route: "שמש ים", dispatcher: "סדרן", contact: DISPATCHER, by: "phone" });
    assert.match(card.text, /קיבלת את הנסיעה/);
    assert.match(card.text, /wa\.me\/972521112222 \(0521112222\)/);
    assert.match(card.text, /מספר של לקוח/);
  } finally {
    env.app.shutdown();
    rmSync(env.dir, { recursive: true, force: true });
  }
});

test("כרטיס איש קשר מהסדרן = קיבלת", async () => {
  const env = makeApp();
  try {
    const { token } = await requestedRide(env);
    env.app.ingestChats({ user: { id: `${PHONE}@s.whatsapp.net` } }, fromDispatcher({ contactMessage: { displayName: "לקוח", vcard: "BEGIN:VCARD\nTEL;type=CELL;waid=972541234567:+972 54-123-4567\nEND:VCARD" } }), PHONE);
    const mine = await call(env.app, "GET", "/api/app/rides?view=mine", null, token);
    assert.equal(mine.body.rides[0].status, "got");
  } finally {
    env.app.shutdown();
    rmSync(env.dir, { recursive: true, force: true });
  }
});

test("לא אישור: המספר של הסדרן עצמו, המספר של הנהג, טקסט בלי מספר, או מסדרן אחר", async () => {
  const env = makeApp();
  try {
    const { token } = await requestedRide(env);
    const sock = { user: { id: `${PHONE}@s.whatsapp.net` } };
    env.app.ingestChats(sock, fromDispatcher({ conversation: "אפשר לחזור אליי 052-111-2222" }, "N1"), PHONE);
    env.app.ingestChats(sock, fromDispatcher({ conversation: "המספר שלך 050-123-4567?" }, "N2"), PHONE);
    env.app.ingestChats(sock, fromDispatcher({ conversation: "רגע בודק" }, "N3"), PHONE);
    env.app.ingestChats(sock, { type: "notify", messages: [{ key: { id: "N4", remoteJid: "972539999999@s.whatsapp.net" }, message: { conversation: "0541234567" } }] }, PHONE);
    const mine = await call(env.app, "GET", "/api/app/rides?view=mine", null, token);
    assert.equal(mine.body.rides[0].status, "requested");
    // "ק" עדיין עובד, ומסומן כמילה
    env.app.ingestChats(sock, fromDispatcher({ conversation: "ק" }, "N5"), PHONE);
    const after = await call(env.app, "GET", "/api/app/rides?view=mine", null, token);
    assert.equal(after.body.rides[0].status, "got");
    assert.equal(after.body.rides[0].approvedBy, "word");
  } finally {
    env.app.shutdown();
    rmSync(env.dir, { recursive: true, force: true });
  }
});

// ---------- חד פעמית, מדבקות מהסוג החדש, והודעות פרטיות רק בזמן חיפוש ----------

test("חד פעמית: וואטסאפ שולח רק סימן, ומוצגת תווית במקום בועה ריקה", async () => {
  const env = pairChats({ downloadMedia: async () => Buffer.from("x") });
  try {
    const jid = `${DISPATCHER}@s.whatsapp.net`;
    const at = Math.floor(Date.now() / 1000);
    // כך זה מגיע למכשיר מקושר: בלי תוכן, רק key.isViewOnce
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "V1", remoteJid: jid, isViewOnce: true }, messageTimestamp: at }] }, PHONE);
    // עטיפה עם התוכן (אם הגיעה): תווית ותמונה עם "חד פעמית"
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "V2", remoteJid: jid }, message: { viewOnceMessageV2: { message: image({ viewOnce: true }) } }, messageTimestamp: at + 1 }] }, PHONE);
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "V3", remoteJid: jid }, message: { viewOnceMessageV2Extension: { message: { audioMessage: { ptt: true, viewOnce: true } } } }, messageTimestamp: at + 2 }] }, PHONE);
    const sync = await env.op("sync", { rev: 0, chat: jid });
    const [v1, v2, v3] = ["V1", "V2", "V3"].map((id) => sync.body.chat.messages.find((m) => m.id === id));
    assert.match(v1.text, /חד פעמית/);
    assert.match(v1.text, /בטלפון/);
    assert.match(v2.text, /תמונה חד פעמית/);
    assert.match(v2.media.caption, /חד פעמית/);
    assert.match(v3.text, /הקלטה חד פעמית/);
    assert.equal(sync.body.chats[0].unread, 3);
  } finally {
    env.done();
  }
});

test("כרטיס נסיעה של הבוט (כפתורים) מגיע בלי תוכן: מוצג הטקסט שהבוט שלח, לא \"חד פעמית\"", async () => {
  const sent = new Map([["R1", "🚕 נסיעה: פ שמש 50"]]);
  const env = pairChats({ downloadMedia: async () => Buffer.from("x"), getSentText: (id) => sent.get(id) || null });
  try {
    const bot = "972500000000@s.whatsapp.net";
    const at = Math.floor(Date.now() / 1000);
    // ידוע: הטקסט של הנסיעה
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "R1", remoteJid: bot, isViewOnce: true }, messageTimestamp: at }] }, PHONE);
    // מהבוט אבל לא ידוע (למשל אחרי עלייה מחדש): לא מוצג בכלל
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "R2", remoteJid: bot, isViewOnce: true }, messageTimestamp: at + 1 }] }, PHONE);
    // כך כרטיס נסיעה מגיע בפועל: עם תוכן, עטוף ב-viewOnceMessage (כדי שהכפתורים יוצגו בטלפון) - זו לא חד פעמית
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "R3", remoteJid: bot }, message: { viewOnceMessage: { message: { interactiveMessage: { body: { text: "🚕 פ שמש 70 רמה ד" } } } } }, messageTimestamp: at + 3 }] }, PHONE);
    // חד פעמית אמיתית מסדרן: עדיין תווית
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "V9", remoteJid: `${DISPATCHER}@s.whatsapp.net`, isViewOnce: true }, messageTimestamp: at + 2 }] }, PHONE);
    const botChat = (await env.op("sync", { rev: 0, chat: bot })).body.chat.messages;
    assert.equal(botChat.find((m) => m.id === "R1").text, "🚕 נסיעה: פ שמש 50");
    assert.equal(botChat.some((m) => m.id === "R2"), false);
    assert.match(botChat.find((m) => m.id === "R3").text, /פ שמש 70/);
    assert.equal(botChat.some((m) => /חד פעמית/.test(m.text || "")), false);
    const disp = (await env.op("sync", { rev: 0, chat: `${DISPATCHER}@s.whatsapp.net` })).body.chat.messages;
    assert.match(disp.find((m) => m.id === "V9").text, /חד פעמית/);
  } finally {
    env.done();
  }
});

test("כרטיס של הבוט: הכפתורים מוצגים באפליקציה, ולחיצה שולחת לבוט את הפקודה", async () => {
  const qr = (t, id) => ({ name: "quick_reply", buttonParamsJson: JSON.stringify({ display_text: t, id }) });
  const menu = { name: "single_select", buttonParamsJson: JSON.stringify({ title: "תפריט", sections: [{ title: "", rows: [{ title: "📋 החיפושים שלי", id: "החיפושים שלי" }, { title: "🛑 תפוס", id: "תפוס" }] }] }) };
  const copy = { name: "cta_copy", buttonParamsJson: JSON.stringify({ display_text: "העתק קוד", copy_code: "ABCD1234" }) };
  const sent = new Map([["B1", { text: "📍 *המיקום נקלט* (ליד *חשמונאים*).", buttons: waButtons([qr("📍 3 ק\"מ", "סביבי 3"), qr("📍 5 ק\"מ", "סביבי 5")]) }]]);
  const env = pairChats({ downloadMedia: async () => Buffer.from("x"), getSentText: (id) => sent.get(id) || null });
  const out = [];
  env.sock.sendMessage = async (jid, content) => {
    out.push([jid, content.text]);
    return { key: { id: `S${out.length}`, remoteJid: jid, fromMe: true } };
  };
  try {
    const bot = "972500000000@s.whatsapp.net";
    const at = Math.floor(Date.now() / 1000);
    // בלי תוכן (כמו שמגיע למכשיר מקושר): מהזיכרון של הבוט
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "B1", remoteJid: bot, isViewOnce: true }, messageTimestamp: at }] }, PHONE);
    // עם תוכן: הכפתורים מתוך ההודעה. תפריט ליד כפתורים = כפתור אחד; העתקה נשארת בטלפון
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "B2", remoteJid: bot }, message: { viewOnceMessage: { message: { interactiveMessage: { body: { text: "✅ *מחפש לך:*" }, nativeFlowMessage: { buttons: [qr("🛑 תפוס", "תפוס"), copy, menu] } } } } }, messageTimestamp: at + 1 }] }, PHONE);
    // תפריט לבד: כל שורה כפתור
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "B3", remoteJid: bot }, message: { interactiveMessage: { body: { text: "תפריט" }, nativeFlowMessage: { buttons: [menu] } } }, messageTimestamp: at + 2 }] }, PHONE);
    const msgs = (await env.op("sync", { rev: 0, chat: bot })).body.chat.messages;
    const by = (id) => msgs.find((m) => m.id === id);
    assert.equal(by("B1").text, "📍 המיקום נקלט (ליד חשמונאים).");
    assert.deepEqual(by("B1").buttons.flat().map((b) => b.t), ["📍 3 ק\"מ", "📍 5 ק\"מ"]);
    assert.equal(by("B2").text, "✅ מחפש לך:");
    assert.deepEqual(by("B2").buttons.flat().map((b) => [b.t, b.k]), [["🛑 תפוס", "c"], ["העתק קוד", "y"], ["☰ תפריט", "c"]]);
    assert.deepEqual(by("B3").buttons.flat().map((b) => b.t), ["📋 החיפושים שלי", "🛑 תפוס"]);
    // לחיצה: הפקודה נשלחת לבוט מהוואטסאפ של הנהג, ובצ'אט רואים את התווית
    const b = by("B1").buttons[1][0];
    const press = await env.op("tgPress", { chat: bot, id: "B1", r: b.r, c: b.c });
    assert.equal(press.body.sent, true, JSON.stringify(press));
    assert.deepEqual(out, [[bot, "סביבי 5"]]);
    const after = (await env.op("sync", { rev: 0, chat: bot })).body.chat.messages;
    assert.equal(after.find((m) => m.id === "S1")?.me, true);
    assert.equal(after.find((m) => m.id === "S1")?.text, "📍 5 ק\"מ");
    const copyBtn = by("B2").buttons[1][0];
    assert.equal((await env.op("tgPress", { chat: bot, id: "B2", r: copyBtn.r, c: copyBtn.c })).body.copy, "ABCD1234");
    assert.equal(out.length, 1);
  } finally {
    env.done();
  }
});

test("מדבקה מהסוג החדש, חבילת מדבקות, הודעת וידאו וסקר: לא ריקים", async () => {
  const png = new Uint8Array([137, 80, 78, 71, 1, 2]);
  const lottie = describeMedia({ lottieStickerMessage: { message: { stickerMessage: { url: "u", directPath: "/d", mimetype: "application/was", isLottie: true, mediaKey: new Uint8Array([1]), pngThumbnail: png } } } });
  assert.deepEqual(lottie.show, { kind: "sticker", mime: "image/png", still: true, thumb: Buffer.from(png).toString("base64") });
  assert.equal(lottie.src, null);
  const env = pairChats({ downloadMedia: async () => { throw new Error("לא אמור להוריד"); } });
  try {
    const jid = `${DISPATCHER}@s.whatsapp.net`;
    const at = Math.floor(Date.now() / 1000);
    const msgs = [
      ["L1", { lottieStickerMessage: { message: { stickerMessage: { mimetype: "application/was", isLottie: true, mediaKey: new Uint8Array([1]), pngThumbnail: png } } } }],
      ["L2", { lottieStickerMessage: { message: { stickerMessage: { mimetype: "application/was", isLottie: true } } } }],
      ["P1", { stickerPackMessage: { name: "חתולים" } }],
      ["T1", { ptvMessage: { url: "https://mmg.whatsapp.net/v", directPath: "/v", mimetype: "video/mp4", mediaKey: new Uint8Array([1]), seconds: 7 } }],
      ["Q1", { pollCreationMessageV3: { name: "מי פנוי?", options: [{ optionName: "אני" }, { optionName: "לא" }] } }],
    ];
    msgs.forEach(([id, message], i) => env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id, remoteJid: jid }, message, messageTimestamp: at + i }] }, PHONE));
    const sync = await env.op("sync", { rev: 0, chat: jid });
    const by = (id) => sync.body.chat.messages.find((m) => m.id === id);
    assert.equal(by("L1").media.still, true);
    assert.match(by("L1").text, /מדבקה/);
    assert.equal(by("L2").media, undefined);
    assert.match(by("L2").text, /מדבקה מונפשת/);
    assert.match(by("P1").text, /חבילת מדבקות: חתולים/);
    assert.equal(by("T1").media.kind, "video");
    assert.match(by("T1").text, /הודעת וידאו/);
    assert.match(by("Q1").text, /סקר: מי פנוי\?\n• אני\n• לא/);
    // מדבקה בלי קובץ להורדה: לא מנסים להוריד
    assert.equal((await env.op("media", { chat: jid, id: "L1", part: 0 })).status, 404);
  } finally {
    env.done();
  }
});

test("הודעות פרטיות רק בזמן חיפוש: בלי חיפוש לא נשמרות, עם חיפוש כן, וצ'אט פעיל ממשיך", async () => {
  let searching = false;
  const env = pairChats({ downloadMedia: async () => Buffer.from("x"), acceptPrivate: () => searching });
  try {
    const jid = `${DISPATCHER}@s.whatsapp.net`;
    const other = "972533334444@s.whatsapp.net";
    const at = Math.floor(Date.now() / 1000);
    const say = (id, from, text) => env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id, remoteJid: from }, message: { conversation: text }, messageTimestamp: at }] }, PHONE);
    say("A1", other, "שלום, מה נשמע?");
    let sync = await env.op("sync", { rev: 0 });
    assert.equal(sync.body.chats.length, 0);
    searching = true;
    say("A2", jid, "פנימי שמש, מי לוקח?");
    // הנהג ענה מהוואטסאפ בזמן החיפוש
    env.chats.ingest(env.sock, { type: "append", messages: [{ key: { id: "A3", remoteJid: jid, fromMe: true }, message: { conversation: "תן" }, messageTimestamp: at }] }, PHONE);
    searching = false;
    // החיפוש נעצר: הסדרן עונה עם הכתובת, ועדיין מגיע (צ'אט שהנהג כתב בו ב-3 השעות האחרונות)
    say("A4", jid, "חפציבה 12, 0541234567");
    say("A5", other, "עוד הודעה");
    sync = await env.op("sync", { rev: 0, chat: jid });
    assert.deepEqual(sync.body.chats.map((c) => c.id), [jid]);
    assert.deepEqual(sync.body.chat.messages.map((m) => m.id), ["A2", "A3", "A4"]);
  } finally {
    env.done();
  }
});

test("טלגרם: הודעה פרטית מאדם לפי אותה הגדרה כמו וואטסאפ, ובוט רק בצ'אט פעיל", async () => {
  let searching = false;
  const env = pairChats({ downloadMedia: async () => Buffer.from("x"), acceptPrivate: () => searching });
  try {
    const at = Date.now();
    const msg = (bot, id, text) => env.chats.telegramEvent(PHONE, { kind: "message", bot, id, at, text, name: "יוסי" });
    assert.equal(env.chats.telegramActive(PHONE, "u777"), false);
    assert.equal(msg("u777", 1, "היי"), false);
    searching = true;
    assert.equal(env.chats.telegramActive(PHONE, "u777"), true);
    assert.equal(msg("u777", 2, "יש לך נסיעה?"), true);
    // בוט בלי צ'אט פעיל לא נכנס גם בזמן חיפוש
    assert.equal(env.chats.telegramActive(PHONE, "somestationbot"), false);
    assert.equal(msg("somestationbot", 3, "פרסומת"), false);
    const sync = await env.op("sync", { rev: 0, chat: "tg:u777" });
    assert.deepEqual(sync.body.chat.messages.map((m) => m.text), ["יש לך נסיעה?"]);
  } finally {
    env.done();
  }
});

test("תקלה בבדיקת החיפוש לא מפילה הודעות", async () => {
  const env = pairChats({ downloadMedia: async () => Buffer.from("x"), acceptPrivate: () => { throw new Error("x"); } });
  try {
    const jid = `${DISPATCHER}@s.whatsapp.net`;
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "E1", remoteJid: jid }, message: { conversation: "היי" }, messageTimestamp: Math.floor(Date.now() / 1000) }] }, PHONE);
    const sync = await env.op("sync", { rev: 0, chat: jid });
    assert.equal(sync.body.chat.messages.length, 1);
  } finally {
    env.done();
  }
});

test("תגובות אימוג'י: לייק של הסדרן מוצג, והנהג שם ומסיר תגובה מהאפליקציה", async () => {
  const env = pairChats({ downloadMedia: async () => Buffer.from("x") });
  const sent = [];
  env.sock.sendMessage = async (jid, content) => {
    sent.push({ jid, content });
    return { key: { id: `R${sent.length}`, remoteJid: jid, fromMe: true }, message: { reactionMessage: { key: content.react.key, text: content.react.text } } };
  };
  try {
    const jid = `${DISPATCHER}@s.whatsapp.net`;
    const at = Math.floor(Date.now() / 1000);
    const ingest = (m) => env.chats.ingest(env.sock, { type: "notify", messages: [{ messageTimestamp: at, ...m }] }, PHONE);
    ingest({ key: { id: "MINE", remoteJid: jid, fromMe: true }, message: { conversation: "לוקח" } });
    ingest({ key: { id: "HIS", remoteJid: jid }, message: { conversation: "רחוב הרצל 5" } });
    // הסדרן עשה לייק להודעה של הנהג
    ingest({ key: { id: "X1", remoteJid: jid }, message: { reactionMessage: { key: { id: "MINE", remoteJid: jid, fromMe: false }, text: "👍" } } });
    let sync = await env.op("sync", { rev: 0, chat: jid });
    assert.deepEqual(sync.body.chat.messages.find((m) => m.id === "MINE").reactions, { them: "👍" });
    assert.equal(sync.body.chat.messages.length, 2, "התגובה היא לא בועה חדשה");
    assert.equal(sync.body.chats[0].unread, 1);

    // הנהג שם ❤️ על ההודעה של הסדרן
    const r = await env.op("react", { chat: jid, id: "HIS", emoji: "❤️" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(sent[0].jid, jid);
    assert.deepEqual(sent[0].content.react, { text: "❤️", key: { remoteJid: jid, id: "HIS", fromMe: false } });
    // ההעתק שחוזר מוואטסאפ לא משנה כלום
    env.chats.ingest(env.sock, { type: "append", messages: [{ key: { id: "R1", remoteJid: jid, fromMe: true }, message: { reactionMessage: { key: { id: "HIS", remoteJid: jid }, text: "❤️" } }, messageTimestamp: at }] }, PHONE);
    sync = await env.op("sync", { rev: 0, chat: jid });
    assert.deepEqual(sync.body.chat.messages.find((m) => m.id === "HIS").reactions, { me: "❤️" });

    // הסרה מהאפליקציה, והסדרן מוריד את הלייק מהטלפון שלו
    assert.equal((await env.op("react", { chat: jid, id: "HIS", emoji: "" })).status, 200);
    assert.equal(sent[1].content.react.text, "");
    ingest({ key: { id: "X2", remoteJid: jid }, message: { reactionMessage: { key: { id: "MINE", remoteJid: jid }, text: "" } } });
    sync = await env.op("sync", { rev: 0, chat: jid });
    assert.ok(sync.body.chat.messages.every((m) => !m.reactions));

    // לא תקין: טקסט, הודעה לא קיימת, צ'אט זר
    assert.equal((await env.op("react", { chat: jid, id: "HIS", emoji: "שלום" })).status, 400);
    assert.equal((await env.op("react", { chat: jid, id: "NOPE", emoji: "👍" })).status, 404);
    assert.equal((await env.op("react", { chat: "972529999999@s.whatsapp.net", id: "HIS", emoji: "👍" })).status, 404);
    assert.equal(sent.length, 2);
    // תגובה על הודעה שלא בצ'אט: מתעלמים
    ingest({ key: { id: "X3", remoteJid: jid }, message: { reactionMessage: { key: { id: "OLD" }, text: "😂" } } });
    sync = await env.op("sync", { rev: 0, chat: jid });
    assert.equal(sync.body.chat.messages.length, 2);
  } finally {
    env.done();
  }
});

test("30 צ'אטים, 300 הודעות בצ'אט, והישנות נטענות בחלקים", async () => {
  const env = pairChats({});
  try {
    const at = Math.floor(Date.now() / 1000) - 5000;
    // 35 צ'אטים שונים: נשארים 30 האחרונים
    for (let i = 0; i < 35; i++) {
      const jid = `9725200000${String(i).padStart(2, "0")}@s.whatsapp.net`;
      env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: `C${i}`, remoteJid: jid }, message: { conversation: `שלום ${i}` }, messageTimestamp: at + i }] }, PHONE);
    }
    let sync = await env.op("sync", { rev: 0 });
    assert.equal(sync.body.chats.length, 30);
    assert.equal(sync.body.chats[0].last.text, "שלום 34");

    // 320 הודעות בצ'אט אחד: נשמרות 300, בסנכרון 80 האחרונות
    const jid = "972520000034@s.whatsapp.net";
    for (let i = 0; i < 320; i++) {
      env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: `M${i}`, remoteJid: jid }, message: { conversation: `הודעה ${i}` }, messageTimestamp: at + 100 + i }] }, PHONE);
    }
    sync = await env.op("sync", { rev: 0, chat: jid });
    const latest = sync.body.chat.messages;
    assert.equal(latest.length, 80);
    assert.equal(latest.at(-1).text, "הודעה 319");
    assert.equal(sync.body.chat.more, true);

    let before = latest[0].id;
    const all = [...latest];
    for (let page = 0; page < 5; page++) {
      const older = await env.op("older", { chat: jid, before });
      assert.equal(older.status, 200);
      all.unshift(...older.body.messages);
      if (!older.body.more) break;
      before = older.body.messages[0].id;
    }
    assert.equal(all.length, 300);
    assert.equal(all[0].text, "הודעה 20");
    assert.equal(new Set(all.map((m) => m.id)).size, 300);
    assert.ok(all.every((m) => !m.jid && !m.src));
    assert.equal((await env.op("older", { chat: "972529999999@s.whatsapp.net", before: "x" })).status, 404);
  } finally {
    env.done();
  }
});

test("צ'אט עם מספר מוסתר (@lid) מקבל את המספר האמיתי, כדי שיימצא באנשי הקשר", async () => {
  const env = pairChats({});
  try {
    const lid = "123456789012345@lid";
    let asked = 0;
    env.sock.signalRepository = { lidMapping: { getPNForLID: async (j) => { asked++; return j === lid ? `${DISPATCHER}:0@s.whatsapp.net` : null; } } };
    env.chats.ingest(env.sock, { type: "notify", messages: [{ key: { id: "L1", remoteJid: lid, fromMe: false }, message: { conversation: "יש נסיעה" }, pushName: "אהרון", messageTimestamp: Math.floor(Date.now() / 1000) }] }, PHONE);
    const first = await env.op("sync", { rev: 0 });
    assert.equal(first.body.chats[0].phone, null, "עדיין לא ידוע");
    await new Promise((r) => setTimeout(r, 10));
    const second = await env.op("sync", { rev: 0, chat: lid });
    const chat = second.body.chats.find((c) => c.name === "אהרון");
    assert.equal(chat.phone, DISPATCHER);
    assert.equal(chat.id, `${DISPATCHER}@s.whatsapp.net`);
    assert.equal(second.body.chat.messages[0].text, "יש נסיעה", "הצ'אט הפתוח לפי ה-lid הישן עדיין נמצא");
    await env.op("sync", { rev: 0 });
    assert.equal(asked, 1, "לא שואלים שוב");
  } finally {
    env.done();
  }
});

test("קישור וואטסאפ: נפתח צ'אט עם המספר בלי לשלוח כלום, ומשם אפשר לכתוב", async () => {
  const env = pairChats({});
  try {
    const phone = "972521112233";
    const opened = await env.op("openPhone", { phone });
    assert.equal(opened.status, 200);
    assert.equal(opened.body.chat, `${phone}@s.whatsapp.net`);
    const sync = await env.op("sync", { rev: 0, chat: opened.body.chat });
    assert.equal(sync.body.chats.find((c) => c.id === opened.body.chat)?.phone, phone);
    assert.deepEqual(sync.body.chat.messages, [], "שום הודעה לא נשלחה");
    assert.equal((await env.op("openPhone", { phone })).body.chat, opened.body.chat, "אותו צ'אט");
    for (const bad of ["", "0501234567", "123", "972521112233@g.us", null]) {
      assert.equal((await env.op("openPhone", { phone: bad })).status, 400);
    }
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

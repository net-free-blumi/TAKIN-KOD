// סטטוס שמגיע מוואטסאפ מאושר פעם אחת, בלי קוד שגיאה, דרך הסוקט האמיתי של Baileys rc14 (בלי רשת)
import fs from "node:fs";
import { EventEmitter } from "node:events";
import makeWASocket, { initAuthCreds } from "@whiskeysockets/baileys";
import { buildAckStanza } from "@whiskeysockets/baileys/lib/Utils/stanza-ack.js";
import { ackStatusStanzas } from "./status-ack.js";

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "✅" : "❌"} ${name}`); if (!ok) failed++; };
const status = (id, from = "status@broadcast") => ({ tag: "status", attrs: { id, from, type: "media", participant: "111@lid", t: "1", offline: "0" }, content: [] });

const sent = [];
const logs = [];
const sock = { ws: new EventEmitter(), user: { id: "972500000123:1@s.whatsapp.net" }, sendMessageAck: async (node, error) => { sent.push(buildAckStanza(node, error, "me")); } };
ackStatusStanzas(sock, { log: (t) => logs.push(t), now: () => 1e12 });
for (let i = 0; i < 50; i++) sock.ws.emit("CB:status", status(`S${i}`));
sock.ws.emit("CB:status", status("G1", "123@g.us"));
await new Promise((r) => setTimeout(r, 10));
const a = sent[0]?.attrs || {};
check("כל סטטוס אושר פעם אחת, גם סטטוס של קבוצה", sent.length === 51 && new Set(sent.map((s) => s.attrs.id)).size === 51);
check("האישור בפורמט שוואטסאפ מצפה לו (ack, class=status, אותו מזהה, שולח וסוג)", sent[0].tag === "ack" && a.class === "status" && a.id === "S0" && a.to === "status@broadcast" && a.type === "media" && a.participant === "111@lid");
check("בלי קוד שגיאה (אישור עם שגיאה משאיר את הסטטוס בתור)", sent.every((s) => !("error" in s.attrs)));
check("שורת לוג אחת ולא אחת לכל סטטוס, ובלי מספר מלא", logs.length === 1 && !logs[0].includes("972500000123"));

sock.sendMessageAck = async () => { throw new Error("Connection Closed"); };
let crashed = false;
process.once("unhandledRejection", () => { crashed = true; });
sock.ws.emit("CB:status", status("X"));
sock.ws.emit("CB:status", { tag: "status", attrs: {} });
await new Promise((r) => setTimeout(r, 20));
check("חיבור שנסגר או פריט פגום לא מפילים את הבוט", !crashed);

// הסוקט האמיתי: Baileys rc14 לא מאזין לסטטוס, ואחרי ההתקנה יש מאזין אחד
const quiet = { level: "silent", child: () => quiet, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} };
const real = makeWASocket({ version: [2, 3000, 1], auth: { creds: initAuthCreds(), keys: { get: async () => ({}), set: async () => {} } }, logger: quiet, waWebSocketUrl: "ws://127.0.0.1:9" });
real.ev.on("connection.update", () => {});
const before = real.ws.listenerCount("CB:status");
ackStatusStanzas(real);
check("Baileys rc14 לא מטפל בסטטוס לבד (אחרי שדרוג: להסיר את הקובץ הזה)", before === 0);
check("המאזין נוסף לסוקט האמיתי, ו-sendMessageAck קיים בו", real.ws.listenerCount("CB:status") === 1 && typeof real.sendMessageAck === "function");
check("מחובר בבניית כל סוקט רגיל", /if \(!pairing\) ackStatusStanzas\(sock\)/.test(fs.readFileSync(new URL("./session-manager.js", import.meta.url), "utf8")));

console.log(failed ? `\n❌ ${failed} נכשלו` : "\n✅ הכל עבר");
process.exit(failed ? 1 : 0);

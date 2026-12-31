// לולאת ההודעה שלא מתפענחת (31.12): עם מונה הנסיונות האמיתי של Baileys rc14 ועם המאזין האמיתי של session-manager
import fs from "node:fs";
import { EventEmitter } from "node:events";
import { MessageRetryManager } from "@whiskeysockets/baileys/lib/Utils/message-retry-manager.js";
import { createRepeatGuard, MAX_DELIVERIES } from "./repeat-guard.js";

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "✅" : "❌"} ${name}`); if (!ok) failed++; };

const src = fs.readFileSync(new URL("./session-manager.js", import.meta.url), "utf8");
const start = src.indexOf("function fastSkipOldGroupBacklog(sock) {");
const body = src.slice(start, src.indexOf("\n}\n", start) + 3);
const build = new Function("createRepeatGuard", "requestNextOfflineBatch", "BACKLOG_SKIP_AGE_SEC", "console", `let backlogSkipped = 0, backlogSkipLogAt = 0; ${body}; return fastSkipOldGroupBacklog;`);

// Baileys: כל הגעה של הודעה שלא מתפענחת היא נסיון, ואחרי 5 המונה מתאפס (כמו sendRetryRequest ב-rc14)
function setup(guard = createRepeatGuard) {
  const logs = [];
  const quiet = { debug() {}, info() {}, warn() {}, trace() {} };
  const mgr = new MessageRetryManager(quiet, 5);
  const out = { retries: 0, cleared: 0, acks: 0, handled: [], logs };
  const ws = new EventEmitter();
  ws.on("CB:message", async (node) => {
    out.handled.push(node.attrs.id);
    if (!node.broken) return;
    if (mgr.hasExceededMaxRetries(node.attrs.id)) { mgr.markRetryFailed(node.attrs.id); out.cleared++; return; }
    mgr.incrementRetryCount(node.attrs.id);
    out.retries++;
  });
  const sock = { ws, user: { id: "972500000123:1@s.whatsapp.net" }, sendMessageAck: async () => { out.acks++; } };
  build(guard, () => {}, 180, { log: (t) => logs.push(t) })(sock);
  return { sock, out };
}
const msg = (id, broken = false, from = "1203630001234@g.us") => ({ tag: "message", broken, attrs: { id, from, participant: "111@lid", t: String(Math.floor(Date.now() / 1000)) } });
const settle = () => new Promise((r) => setTimeout(r, 5));

const before = setup(() => ({ over: () => 0 }));
for (let i = 0; i < 600; i++) { before.sock.ws.emit("CB:message", msg("BAD", true)); await null; }
await settle();
check(`בלי ההגנה הלולאה לא נגמרת (${before.out.retries} נסיונות, המונה אופס ${before.out.cleared} פעמים)`, before.out.cleared === 100 && before.out.retries === 500);

const after = setup();
for (let i = 0; i < 600; i++) { after.sock.ws.emit("CB:message", msg("BAD", true)); await null; }
await settle();
check(`עם ההגנה: ${after.out.retries} נסיונות, וכל השאר מאושרים ונעצרים`, after.out.retries === 5 && after.out.handled.length === MAX_DELIVERIES && after.out.acks === 600 - MAX_DELIVERIES);
check("שורת לוג אחת, בלי מספר מלא", after.out.logs.length === 1 && !after.out.logs[0].includes("972500000123") && !after.out.logs[0].includes("1203630001234"));

const live = setup();
for (let i = 0; i < 6000; i++) live.sock.ws.emit("CB:message", msg(`OK${i}`));
live.sock.ws.emit("CB:message", msg("OK1", false, "999@g.us"));
await settle();
check("הודעות רגילות עוברות כולן, בלי אישור נוסף", live.out.handled.length === 6001 && live.out.acks === 0);
const late = setup();
for (let i = 0; i < 5; i++) late.sock.ws.emit("CB:message", msg("LATE", true));
late.sock.ws.emit("CB:message", msg("LATE"));
await settle();
check("הודעה שפוענחה רק בנסיון החמישי עדיין מתקבלת", late.out.handled.length === 6 && late.out.acks === 0);

let t = 0;
const g = createRepeatGuard({ now: () => t });
for (let i = 0; i < 10; i++) g.over(msg("X"));
t = 2 * 60 * 60 * 1000;
check("אחרי שעה הספירה מתחילה מחדש", g.over(msg("X")) === 0);
for (let i = 0; i < 20000; i++) g.over(msg(`M${i}`));
check("הזיכרון מוגבל", g.size <= 5000);

console.log(failed ? `\n❌ ${failed} נכשלו` : "\n✅ הכל עבר");
process.exit(failed ? 1 : 0);

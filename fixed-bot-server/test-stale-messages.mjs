// הודעות שמגיעות באיחור אחרי ניתוק לא נשלחות כנסיעות
import assert from "node:assert/strict";
import { isStaleMessage } from "./index.js";

const now = Date.parse("2026-12-01T08:00:00Z");
const msg = (minAgo, jid) => ({ key: { remoteJid: jid }, messageTimestamp: Math.floor((now - minAgo * 60000) / 1000) });
const G = "120363000000000001@g.us";
const P = "972501234567@s.whatsapp.net";

assert.equal(isStaleMessage(msg(1, G), true, now), false, "נסיעה מלפני דקה בקבוצה: נשלחת");
assert.equal(isStaleMessage(msg(4, G), true, now), true, "נסיעה מלפני 4 דקות בקבוצה: ישנה");
assert.equal(isStaleMessage(msg(60 * 5, G), true, now), true, "נסיעה מ-3 בלילה: ישנה");
assert.equal(isStaleMessage(msg(10, P), false, now), false, "פרטי מלפני 10 דקות: מטופל");
assert.equal(isStaleMessage(msg(20, P), false, now), true, "פרטי מלפני 20 דקות: ישן");
assert.equal(isStaleMessage({ key: { remoteJid: G } }, true, now), false, "בלי זמן: מטופל");
assert.equal(isStaleMessage({ key: { remoteJid: G }, messageTimestamp: { low: Math.floor((now - 3600000) / 1000) } }, true, now), true, "זמן כ-Long");
console.log("✅ test-stale-messages: 7/7");
process.exit(0);

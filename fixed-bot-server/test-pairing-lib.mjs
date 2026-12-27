// קישור מכשיר חדש רץ על baileys-pairing (7.3), והחיבור השוטף על הגרסה הרגילה. סוקטים אמיתיים מול שרת מקומי, בלי רשת
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import pino from "pino";
import makePairingSocket from "baileys-pairing";
import makeWASocket, { generateLoginNode, DEFAULT_CONNECTION_CONFIG } from "@whiskeysockets/baileys";
import { useSafeMultiFileAuthState } from "./safe-auth-state.js";

const silent = net.createServer(() => {}); // מקבל חיבור ולא עונה, כדי שהסוקט יישאר פתוח
await new Promise((r) => silent.listen(0, "127.0.0.1", r));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wa-pair-"));
const open = (make, state) => make({ auth: state, logger: pino({ level: "silent" }), waWebSocketUrl: `ws://127.0.0.1:${silent.address().port}` });

const { state, saveCreds } = await useSafeMultiFileAuthState(dir);
const sock = open(makePairingSocket, state);
assert.equal(sock.authState.creds, state.creds, "הסוקט מעדכן את אותם קבצים שהבוט שומר");
assert.equal(typeof sock.sendMessageAck, "function");

sock.ws.on("error", () => {});
const pending = sock.requestPairingCode("972500000001").catch((e) => e);
assert.equal(state.creds.me.id, "972500000001@s.whatsapp.net");
assert.match(state.creds.pairingCode, /^[1-9A-Z]{8}$/);
console.log("✅ בקשת קוד בספריית הקישור מעדכנת את קובצי החיבור של הבוט");

// הבקשה לא הגיעה לוואטסאפ (השרת המקומי לא עונה): לא נשאר חשבון חצי-רשום
sock.end(undefined);
assert.ok((await pending) instanceof Error);
assert.equal(state.creds.me, undefined);
console.log("✅ בקשת קוד שנכשלה לא משאירה חשבון חצי-רשום");

// מה ש-pair-success כותב לקבצים: הגרסה הרגילה קוראת אותם ומתחברת כמכשיר מקושר
Object.assign(state.creds, { me: { id: "972500000001:7@s.whatsapp.net", name: "~" }, account: { accountSignature: Buffer.alloc(64, 1) } });
await saveCreds();
const again = await useSafeMultiFileAuthState(dir);
const login = generateLoginNode(again.state.creds.me.id, DEFAULT_CONNECTION_CONFIG);
assert.equal(login.device, 7);
assert.deepEqual([...again.state.creds.noiseKey.private], [...state.creds.noiseKey.private]);
const live = open(makeWASocket, again.state);
assert.equal(live.user.id, "972500000001:7@s.whatsapp.net");
console.log("✅ הגרסה הרגילה ממשיכה עם אותם קבצים אחרי הקישור");
fs.rmSync(dir, { recursive: true, force: true });
process.exit(0);

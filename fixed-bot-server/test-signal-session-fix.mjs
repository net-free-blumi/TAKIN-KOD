// בדיקה עם הצפנת libsignal אמיתית בין "בוט" ל"טלפון": התרחיש של 06.12 ("בהמתנה להודעה זו")
import { createRequire } from "module";
import { installSignalSessionFix } from "./signal-session-fix.js";

const require = createRequire(import.meta.url);
const libsignal = require("libsignal");
const { SessionRecord, SessionBuilder, SessionCipher, ProtocolAddress, keyhelper } = libsignal;

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "✅" : "❌"} ${name}`); if (!ok) failed++; };

function makeParty(name) {
  const identity = keyhelper.generateIdentityKeyPair();
  const regId = keyhelper.generateRegistrationId();
  const preKeys = new Map();
  const signed = new Map();
  const sessions = new Map();
  const store = {
    getOurIdentity: async () => identity,
    getOurRegistrationId: async () => regId,
    isTrustedIdentity: async () => true,
    loadPreKey: async (id) => preKeys.get(id),
    removePreKey: async (id) => preKeys.delete(id),
    loadSignedPreKey: async (id) => signed.get(id)?.keyPair,
    loadSession: async (id) => (sessions.has(id) ? SessionRecord.deserialize(sessions.get(id)) : undefined),
    storeSession: async (id, rec) => sessions.set(id, rec.serialize()),
  };
  let nextPre = 1;
  let nextSigned = 1;
  return {
    name, store, sessions,
    addr: new ProtocolAddress(name, 0),
    bundle() {
      const pre = keyhelper.generatePreKey(nextPre++);
      preKeys.set(pre.keyId, pre.keyPair);
      const sp = keyhelper.generateSignedPreKey(identity, nextSigned++);
      signed.set(sp.keyId, sp);
      return {
        identityKey: identity.pubKey, registrationId: regId,
        preKey: { keyId: pre.keyId, publicKey: pre.keyPair.pubKey },
        signedPreKey: { keyId: sp.keyId, publicKey: sp.keyPair.pubKey, signature: sp.signature },
      };
    },
  };
}

const quiet = async (fn) => {
  const { info, warn, log } = console;
  console.info = console.warn = () => {};
  try { return await fn(); } finally { Object.assign(console, { info, warn }); console.log = log; }
};

async function send(from, to, text) {
  const enc = await new SessionCipher(from.store, to.addr).encrypt(Buffer.from(text));
  return enc;
}
async function recv(me, from, enc) {
  const c = new SessionCipher(me.store, from.addr);
  const body = Buffer.from(enc.body, "binary");
  const out = enc.type === 3 ? await c.decryptPreKeyWhisperMessage(body) : await c.decryptWhisperMessage(body);
  return out.toString();
}

// מצב 06.12: הטלפון משתמש בסשן Y, אצל הבוט Y סגור וסשן X פתוח שהטלפון מעולם לא אישר
async function scenario() {
  const bot = makeParty("bot");
  const phone = makeParty("phone");
  await new SessionBuilder(phone.store, bot.addr).initOutgoing(bot.bundle());
  check("1. הטלפון פותח סשן", (await recv(bot, phone, await send(phone, bot, "שלום"))) === "שלום");
  check("2. הבוט עונה והטלפון מפענח", (await recv(phone, bot, await send(bot, phone, "היי"))) === "היי");
  await new SessionBuilder(bot.store, phone.addr).initOutgoing(phone.bundle()); // הבוט פתח X, ההודעה שלו לא הגיעה
  const rec = SessionRecord.deserialize(bot.sessions.get(phone.addr.toString()));
  check("3. אצל הבוט: X פתוח ולא מאושר, Y סגור", !!rec.getOpenSession()?.pendingPreKey && rec.getSessions().length === 2);
  check("4. הטלפון כותב 'פנוי שמש' ב-Y", (await recv(bot, phone, await send(phone, bot, "פנוי שמש"))) === "פנוי שמש");
  const reply = await send(bot, phone, "מחפש בית שמש");
  return { bot, phone, reply };
}

await quiet(async () => {
  // בלי התיקון: הבוט עונה ב-X (הודעת pkmsg) ולא בסשן שהטלפון משתמש בו
  const before = await scenario();
  check("5. בלי התיקון: התשובה נשלחת בסשן החדש שלא אושר (type 3)", before.reply.type === 3);

  installSignalSessionFix();
  const after = await scenario();
  check("6. עם התיקון: התשובה נשלחת בסשן Y שהטלפון משתמש בו (type 1)", after.reply.type === 1);
  let text = null;
  try { text = await recv(after.phone, after.bot, after.reply); } catch (e) { text = `שגיאה: ${e.message}`; }
  check("7. עם התיקון: הטלפון מפענח את התשובה", text === "מחפש בית שמש");
  check("8. ממשיכים לדבר כרגיל אחר כך", (await recv(after.bot, after.phone, await send(after.phone, after.bot, "."))) === "." &&
    (await recv(after.phone, after.bot, await send(after.bot, after.phone, "לא הבנתי"))) === "לא הבנתי");

  // סשן פתוח שהטלפון כבר אישר לא מוחלף בגלל הודעה ישנה שהגיעה באיחור
  const bot = makeParty("bot");
  const phone = makeParty("phone");
  await new SessionBuilder(phone.store, bot.addr).initOutgoing(bot.bundle());
  await recv(bot, phone, await send(phone, bot, "א"));
  await recv(phone, bot, await send(bot, phone, "ב"));
  const late = await send(phone, bot, "ישנה"); // נשלחה ב-Y, תגיע באיחור
  await new SessionBuilder(bot.store, phone.addr).initOutgoing(phone.bundle()); // X
  await recv(phone, bot, await send(bot, phone, "ג")); // הטלפון קיבל את X
  await recv(bot, phone, await send(phone, bot, "ד")); // ומאשר אותו
  const xBase = SessionRecord.deserialize(bot.sessions.get(phone.addr.toString())).getOpenSession().indexInfo.baseKey.toString("base64");
  await recv(bot, phone, late);
  const open = SessionRecord.deserialize(bot.sessions.get(phone.addr.toString())).getOpenSession();
  check("9. הודעה ישנה באיחור לא מחליפה סשן שכבר אושר", open.indexInfo.baseKey.toString("base64") === xBase);
});

console.log(failed ? `\n❌ ${failed} בדיקות נכשלו` : "\n✅ כל בדיקות הסשן עברו");
process.exit(failed ? 1 : 0);

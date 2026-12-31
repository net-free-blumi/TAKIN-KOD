// סשן הצפנה שלא מתנפח: עם libsignal האמיתי ש-Baileys משתמש בו
import * as libsignal from "libsignal";
import { createRequire } from "node:module";
import { installSessionChainLimit, MAX_CHAINS } from "./session-chain-limit.js";

const require = createRequire(import.meta.url);
const curve = require("libsignal/src/curve.js");
const { SessionBuilder, SessionCipher, SessionRecord, ProtocolAddress } = libsignal.default ?? libsignal;
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "✅" : "❌"} ${name}`); if (!ok) failed++; };

function party(name) {
  const identity = curve.generateKeyPair(), signed = curve.generateKeyPair(), pre = curve.generateKeyPair();
  const store = {
    json: null, // כמו בדיסק
    loadSession: async () => (store.json ? SessionRecord.deserialize(JSON.parse(store.json)) : null),
    storeSession: async (id, rec) => { store.json = JSON.stringify(rec.serialize()); },
    isTrustedIdentity: () => true,
    getOurIdentity: () => identity,
    getOurRegistrationId: () => 7,
    loadPreKey: async () => pre, removePreKey: async () => {}, loadSignedPreKey: async () => signed,
  };
  const bundle = { registrationId: 7, identityKey: identity.pubKey, signedPreKey: { keyId: 1, publicKey: signed.pubKey, signature: curve.calculateSignature(identity.privKey, signed.pubKey) }, preKey: { keyId: 1, publicKey: pre.pubKey } };
  return { name, store, bundle, addr: new ProtocolAddress(name, 0) };
}
const send = (from, to, text) => new SessionCipher(from.store, to.addr).encrypt(Buffer.from(text));
const read = async (to, from, m) => {
  const c = new SessionCipher(to.store, from.addr);
  return (await (m.type === 3 ? c.decryptPreKeyWhisperMessage(m.body) : c.decryptWhisperMessage(m.body))).toString();
};
const count = (p) => Object.values(JSON.parse(p.store.json)._sessions).map((s) => Object.keys(s._chains).length).reduce((a, b) => a + b, 0);
async function rounds(a, b, n) {
  let good = 0;
  for (let i = 0; i < n; i++) {
    if (await read(b, a, await send(a, b, `a${i}`)) === `a${i}`) good++;
    if (await read(a, b, await send(b, a, `b${i}`)) === `b${i}`) good++;
  }
  return good === n * 2;
}

const a = party("alice"), b = party("bob");
await new SessionBuilder(a.store, b.addr).initOutgoing(b.bundle);
check("בלי ההגבלה: השיחה עובדת", await rounds(a, b, 400));
const before = count(b);
check(`בלי ההגבלה השרשראות מצטברות (${before} אחרי 400 סבבים)`, before >= 400);

installSessionChainLimit();
installSessionChainLimit(); // התקנה כפולה לא מזיקה
check("סשן מנופח קיים ממשיך לעבוד", await rounds(a, b, 1));
check(`והתכווץ לבד בהודעה הראשונה (${count(b)}, ${count(a)})`, count(b) <= MAX_CHAINS + 2 && count(a) <= MAX_CHAINS + 2);
const burst = [await send(a, b, "x1"), await send(a, b, "x2"), await send(a, b, "x3")];
check("הודעה 3 לפני 1", await read(b, a, burst[2]) === "x3" && await read(b, a, burst[0]) === "x1");
check("עוד 20 סבבים", await rounds(a, b, 20));
check("הודעה שהתעכבה 20 סבבים עדיין מתפענחת", await read(b, a, burst[1]) === "x2");
check("אותה הודעה פעם שנייה נדחית", await read(b, a, burst[1]).then(() => false, () => true));
check("והשיחה ממשיכה אחרי הדחייה", await rounds(a, b, 300));
check(`הגודל קבוע (${count(b)} שרשראות)`, count(b) <= MAX_CHAINS + 2);
const many = await send(b, a, "last");
for (let i = 0; i < 60; i++) await send(b, a, `s${i}`);
check("שליחה רצופה בלי תשובה", await read(a, b, many) === "last" && await rounds(a, b, 5));

console.log(failed ? `\n❌ ${failed} נכשלו` : "\n✅ הכל עבר");
process.exit(failed ? 1 : 0);

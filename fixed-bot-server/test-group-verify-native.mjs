// האימות המהיר נותן אותה תשובה כמו curve25519-js, על מפתחות והודעות אקראיים ועל הצפנת קבוצה אמיתית
import { createRequire } from "module";
import { randomBytes } from "node:crypto";
import { GroupCipher, GroupSessionBuilder } from "@whiskeysockets/baileys/lib/Signal/Group/index.js";
import { SenderKeyRecord } from "@whiskeysockets/baileys/lib/Signal/Group/sender-key-record.js";
import { installNativeGroupVerify, verifyNative } from "./group-verify-native.js";

const curve = createRequire(import.meta.url)("libsignal/src/curve.js");
let failed = 0;
const check = (name, ok) => { console.log(`${ok ? "✅" : "❌"} ${name}`); if (!ok) failed++; };

let valid = 0, signBits = new Set(), agree = 0, tampered = 0;
const N = 150;
for (let i = 0; i < N; i++) {
  const pair = curve.generateKeyPair();
  const msg = randomBytes(1 + i * 7);
  const sig = curve.calculateSignature(pair.privKey, msg);
  signBits.add(sig[63] & 0x80);
  if (verifyNative(pair.pubKey, msg, sig)) valid++;
  if (curve.verifySignature(pair.pubKey, msg, sig)) agree++;
  // שינוי ביט אחד בחתימה, בהודעה או במפתח
  const badSig = Buffer.from(sig); badSig[i % 64] ^= 1 << (i % 8);
  const badMsg = Buffer.from(msg); badMsg[i % msg.length] ^= 1;
  if (!verifyNative(pair.pubKey, msg, badSig) && !verifyNative(pair.pubKey, badMsg, sig) && !verifyNative(curve.generateKeyPair().pubKey, msg, sig)) tampered++;
}
check(`כל ${N} החתימות התקינות אושרו, כמו בבדיקה המקורית`, valid === N && agree === N);
check("נבדקו מפתחות עם שני ביטי הסימן", signBits.size === 2);
check(`חתימה, הודעה או מפתח ששונו לא אושרו (${tampered}/${N})`, tampered === N);
check("קלט פגום לא מפיל", verifyNative(Buffer.alloc(5), Buffer.alloc(1), Buffer.alloc(64)) === false && verifyNative(Buffer.alloc(33, 5), Buffer.alloc(1), Buffer.alloc(3)) === false);

installNativeGroupVerify();
installNativeGroupVerify();
const party = () => {
  let saved;
  return { loadSenderKey: async () => (saved ? SenderKeyRecord.deserialize(saved) : new SenderKeyRecord()), storeSenderKey: async (n, r) => { saved = Buffer.from(JSON.stringify(r.serialize())); } };
};
const name = { toString: () => "g" };
const [a, b] = [party(), party()];
await new GroupSessionBuilder(b).process(name, await new GroupSessionBuilder(a).create(name));
const [out, inn] = [new GroupCipher(a, name), new GroupCipher(b, name)];
let read = 0, ms = 0;
for (let i = 0; i < 100; i++) {
  const m = await out.encrypt(Buffer.from(`נסיעה ${i}`));
  const t = performance.now();
  if ((await inn.decrypt(m)).toString() === `נסיעה ${i}`) read++;
  ms += performance.now() - t;
}
check(`100 הודעות קבוצה פוענחו (${(ms / 100).toFixed(2)}ms להודעה)`, read === 100);
const forged = Buffer.from(await out.encrypt(Buffer.from("מזויף")));
forged[forged.length - 70] ^= 1;
check("הודעה מזויפת עדיין נדחית", await inn.decrypt(forged).then(() => false, (e) => /Invalid signature/.test(e.message)));

console.log(failed ? `\n❌ ${failed} נכשלו` : "\n✅ הכל עבר");
process.exit(failed ? 1 : 0);

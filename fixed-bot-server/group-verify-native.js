// אימות החתימה של הודעות קבוצה בקוד המובנה של Node (OpenSSL) במקום בחישוב ב-JavaScript.
//
// על כל הודעת קבוצה Baileys בודק את חתימת השולח דרך curve25519-js, שכתוב כולו ב-JavaScript.
// נמדד: כ-15ms להודעה, רוב זמן הפענוח שלה, ובזמן הזה הבוט לא עושה שום דבר אחר. דרך OpenSSL: כ-0.1ms.
//
// אותה בדיקה בדיוק: חתימת XEdDSA היא חתימת Ed25519 אחרי המרת המפתח הציבורי (y = (u-1)/(u+1)),
// כשביט הסימן של המפתח שמור בבית האחרון של החתימה.
// "תקין" מתקבל רק אם OpenSSL אישר את החתימה. בכל מקרה אחר (לא אישר, או שגיאה) מכריעה הבדיקה המקורית,
// כך שאף הודעה שהתקבלה קודם לא תידחה.
import { createPublicKey, verify } from "node:crypto";
import { SenderKeyMessage } from "@whiskeysockets/baileys/lib/Signal/Group/sender-key-message.js";

const P = 2n ** 255n - 19n;
const ED25519_DER = Buffer.from("302a300506032b6570032100", "hex");
const SIGNATURE_LENGTH = 64;
const MAX_KEYS = 20000; // שולח × קבוצה × סימן

function modInverse(a) {
  let [r0, r1, s0, s1] = [P, a % P, 0n, 1n];
  while (r1) {
    const q = r0 / r1;
    [r0, r1, s0, s1] = [r1, r0 - q * r1, s1, s0 - q * s1];
  }
  return ((s0 % P) + P) % P;
}

// מפתח X25519 (32 בתים) + ביט סימן -> מפתח Ed25519 של Node
export function edwardsKey(montgomery, signBit) {
  const le = Buffer.from(montgomery);
  le[31] &= 0x7f;
  const u = BigInt(`0x${le.reverse().toString("hex")}`) % P;
  const y = (((u - 1n + P) % P) * modInverse(u + 1n)) % P;
  const raw = Buffer.from(y.toString(16).padStart(64, "0"), "hex").reverse();
  raw[31] |= signBit;
  return createPublicKey({ key: Buffer.concat([ED25519_DER, raw]), format: "der", type: "spki" });
}

const keys = new Map();
function cachedKey(montgomery, signBit) {
  const id = montgomery.toString("base64") + signBit;
  let key = keys.get(id);
  if (!key) {
    key = edwardsKey(montgomery, signBit);
    keys.set(id, key);
    if (keys.size > MAX_KEYS) keys.delete(keys.keys().next().value);
  }
  return key;
}

// true = החתימה תקינה. false = לא אושרה כאן, ומי שקורא בודק בדרך המקורית
export function verifyNative(publicKey, message, signature) {
  try {
    const pub = Buffer.from(publicKey);
    const raw = pub.length === 33 && pub[0] === 5 ? pub.subarray(1) : pub;
    if (raw.length !== 32 || signature.length !== SIGNATURE_LENGTH) return false;
    const sig = Buffer.from(signature);
    const signBit = sig[63] & 0x80;
    sig[63] &= 0x7f;
    return verify(null, message, cachedKey(raw, signBit), sig);
  } catch (e) {
    return false;
  }
}

export function installNativeGroupVerify() {
  const proto = SenderKeyMessage.prototype;
  if (proto.__nativeVerify) return;
  proto.__nativeVerify = true;
  const original = proto.verifySignature;
  proto.verifySignature = function (signatureKey) {
    const at = this.serialized.length - SIGNATURE_LENGTH;
    if (verifyNative(signatureKey, this.serialized.subarray(0, at), this.serialized.subarray(at))) return;
    original.call(this, signatureKey);
  };
}

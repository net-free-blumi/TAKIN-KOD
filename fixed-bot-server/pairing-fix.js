// pairing-fix.js - תיקוני צימוד מעל Baileys 7.0.0-rc14 (מתוקן ב-Baileys עצמו רק בגרסאות 7.x הסופיות).
// 1. קוד צימוד: rc14 שולחת link_code_pairing_nonce כתו "0" (0x30) במקום בייט אפס, והטלפון דוחה את הקישור
//    ("קישור המכשיר נכשל"). היא גם לא מחכה לתשובת וואטסאפ, ולכן קוד שסורב נראה תקין.
// 2. ברקוד: וואטסאפ שולח companion_reg_refresh, ומצפה לברקוד עם סוד חדש. rc14 מתעלמת, והסריקה נכשלת.
// בשדרוג ל-Baileys 7.3 ומעלה אפשר למחוק את הקובץ.
import { randomBytes } from "node:crypto";
import {
  S_WHATSAPP_NET,
  DEFAULT_CONNECTION_CONFIG,
  aesEncryptCTR,
  bytesToCrockford,
  derivePairingCodeKey,
  getCompanionPlatformId,
  jidEncode,
} from "@whiskeysockets/baileys";

const HELLO_TIMEOUT_MS = 20000;

export async function requestLinkCode(sock, phone, browser = DEFAULT_CONNECTION_CONFIG.browser) {
  const creds = sock.authState.creds;
  const previous = { me: creds.me, pairingCode: creds.pairingCode };
  const code = bytesToCrockford(randomBytes(5));
  const me = { id: jidEncode(phone, "s.whatsapp.net"), name: "~" };
  creds.pairingCode = code;
  creds.me = me;
  sock.ev.emit("creds.update", creds);

  const node = (tag, content) => ({ tag, attrs: {}, content });
  try {
    const salt = randomBytes(32);
    const iv = randomBytes(16);
    const key = await derivePairingCodeKey(code, salt);
    const wrapped = Buffer.concat([salt, iv, aesEncryptCTR(creds.pairingEphemeralKeyPair.public, key, iv)]);
    await sock.query({
      tag: "iq",
      attrs: { to: S_WHATSAPP_NET, type: "set", id: sock.generateMessageTag(), xmlns: "md" },
      content: [{
        tag: "link_code_companion_reg",
        attrs: { jid: me.id, stage: "companion_hello", should_show_push_notification: "true" },
        content: [
          node("link_code_pairing_wrapped_companion_ephemeral_pub", wrapped),
          node("companion_server_auth_key_pub", creds.noiseKey.public),
          node("companion_platform_id", getCompanionPlatformId(browser)),
          node("companion_platform_display", `${browser[1]} (${browser[0]})`),
          node("link_code_pairing_nonce", Buffer.alloc(1)),
        ],
      }],
    }, HELLO_TIMEOUT_MS);
  } catch (err) {
    // בלי זה החיבור הבא יראה me וינסה להתחבר עם חשבון שמעולם לא נרשם
    if (creds.pairingCode === code && creds.me === me) {
      creds.pairingCode = previous.pairingCode;
      creds.me = previous.me;
      sock.ev.emit("creds.update", creds);
    }
    throw err;
  }
  return code;
}

// rc14 בונה כל ברקוד עם הסוד שהיה בתחילת הצימוד. מחליפים אותו בסוד הנוכחי (השדה שלפני האחרון).
export function currentQr(sock, qr) {
  const secret = sock?.authState?.creds?.advSecretKey;
  const parts = String(qr).split(",");
  if (!secret || parts.length < 5) return qr;
  parts[parts.length - 2] = secret;
  return parts.join(",");
}

export function handleRegRefresh(sock, onRefresh) {
  let lastQr = null;
  sock.ev.on("connection.update", ({ qr }) => { if (qr) lastQr = qr; });
  sock.ws.on("CB:notification,type:companion_reg_refresh", (node) => {
    const children = Array.isArray(node?.content) ? node.content : [];
    if (!children.some((c) => c?.tag === "companion_reg_refresh" || c?.tag === "pair-device-rotate-qr")) return;
    const creds = sock.authState.creds;
    if (creds.me) return; // כבר מקושר, או קוד צימוד שממתין: הסוד הנוכחי בשימוש
    creds.advSecretKey = randomBytes(32).toString("base64");
    sock.ev.emit("creds.update", { advSecretKey: creds.advSecretKey });
    onRefresh?.();
    if (lastQr) sock.ev.emit("connection.update", { qr: currentQr(sock, lastQr) });
  });
}

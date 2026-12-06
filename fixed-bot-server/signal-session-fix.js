// תיקון "בהמתנה להודעה זו" בתשובה הראשונה לנהג אחרי הפסקה.
// נמדד 06.12: הטלפון של הנהג כתב לבוט בסשן הצפנה ישן, שאצלנו סומן כ"סגור", והבוט ענה בסשן
// חדש שהטלפון מעולם לא אישר (pendingPreKey). הטלפון לא פענח את התשובה, ביקש שליחה חוזרת, ורק אחרי
// הודעה נוספת מהנהג זה הסתדר. libsignal מפענח הודעה בסשן סגור אבל ממשיך לענות בסשן הפתוח.
// כאן: כשהמכשיר השני כתב עכשיו בסשן סגור, והסשן הפתוח שלנו עוד לא אושר על ידו (או שאין סשן פתוח),
// חוזרים לסשן שהוא באמת משתמש בו. סשן פתוח שהמכשיר כבר אישר לא מוחלף לעולם.
import { createRequire } from "module";

const require = createRequire(import.meta.url);

export function shouldReopenSession(record, used) {
  if (!record || !used || !record.isClosed(used)) return false;
  const open = record.getOpenSession();
  return !open || !!open.pendingPreKey;
}

export function reopenUsedSession(record, used) {
  const open = record.getOpenSession();
  if (open) open.indexInfo.closed = Date.now(); // בלי closeSession: הוא מדפיס את כל המפתחות ללוג
  used.indexInfo.closed = -1;
}

export function installSignalSessionFix() {
  const SessionCipher = require("libsignal/src/session_cipher.js");
  const errors = require("libsignal/src/errors.js");
  const proto = SessionCipher.prototype;
  if (proto.__reopenUsedSessionFix) return;
  proto.__reopenUsedSessionFix = true;
  // העתק של decryptWhisperMessage מ-libsignal 6.0.0, עם החזרה לסשן שהמכשיר השני כתב בו
  proto.decryptWhisperMessage = async function decryptWhisperMessage(data) {
    if (!Buffer.isBuffer(data)) throw new TypeError(`Expected Buffer instead of: ${data?.constructor?.name}`);
    return await this.queueJob(async () => {
      const record = await this.getRecord();
      if (!record) throw new errors.SessionError("No session record");
      const result = await this.decryptWithSessions(data, record.getSessions());
      const remoteIdentityKey = result.session.indexInfo.remoteIdentityKey;
      if (!(await this.storage.isTrustedIdentity(this.addr.id, remoteIdentityKey))) {
        throw new errors.UntrustedIdentityKeyError(this.addr.id, remoteIdentityKey);
      }
      if (shouldReopenSession(record, result.session)) {
        reopenUsedSession(record, result.session);
        console.log(`🔐 [הצפנה] ${this.addr.toString()} כתב בסשן ישן שלא אישר את החדש - עונים לו באותו סשן (מונע "בהמתנה להודעה זו")`);
      }
      await this.storeRecord(record);
      return result.plaintext;
    });
  };
}

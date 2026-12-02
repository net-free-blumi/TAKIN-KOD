// status-tracker.js - סטטוסים של הבוט הראשי: למי הם מוצגים ומי צפה בהם.
//
// - אנשי קשר: וואטסאפ בטלפון מציג סטטוס לאנשי הקשר אוטומטית, אבל חיבור מקושר (Baileys) חייב לקבל רשימה.
//   לכן נאספים כאן כל אנשי הקשר של הבוט (מסנכרון אנשי הקשר) וכל מי שכתב לבוט בפרטי.
// - צפיות: כשמישהו צופה בסטטוס, וואטסאפ שולח "נקרא" על ההודעה ב-status@broadcast. נשמר מי ומתי.
// הכול בקובץ אחד, סטטוסים של 7 הימים האחרונים.
import fs from "node:fs";
import path from "node:path";

const KEEP_MS = 30 * 24 * 60 * 60 * 1000; // 30 יום: באתר אפשר לראות סטטוסים של ימים קודמים
const MAX_POSTS = 200;
export const MAX_AUDIENCE = 2500;
export const STATUS_JID = "status@broadcast";

const phoneOfJid = (jid) => {
  const s = String(jid || "");
  if (!s.endsWith("@s.whatsapp.net")) return "";
  const p = s.split("@")[0].split(":")[0];
  return /^\d{9,15}$/.test(p) ? p : "";
};

export function createStatusTracker({ file, now = Date.now, onError = () => {} } = {}) {
  const state = load();
  let timer = null;

  function load() {
    try {
      if (file && fs.existsSync(file)) {
        const d = JSON.parse(fs.readFileSync(file, "utf8"));
        return { contacts: d.contacts || {}, posts: d.posts || [], sync: d.sync || {} };
      }
    } catch (err) {
      onError(err);
    }
    return { contacts: {}, posts: [], sync: {} };
  }
  function save() {
    if (!file || timer) return;
    timer = setTimeout(() => {
      timer = null;
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file + ".tmp", JSON.stringify(state));
        fs.renameSync(file + ".tmp", file);
      } catch (err) {
        onError(err);
      }
    }, 3000);
    timer.unref?.();
  }

  /** איש קשר של הבוט: מספר (או jid רגיל) ושם אם יש */
  function addContact(phoneOrJid, name = "") {
    const phone = /^\d+$/.test(String(phoneOrJid)) ? String(phoneOrJid) : phoneOfJid(phoneOrJid);
    if (!phone || phone.length < 9) return false;
    const prev = state.contacts[phone];
    const nextName = String(name || prev?.name || "").slice(0, 60);
    if (prev && prev.name === nextName) return false;
    state.contacts[phone] = { name: nextName, at: prev?.at || now() };
    save();
    return true;
  }

  // אירועי Baileys: contacts.upsert / contacts.update / messaging-history.set
  function addContacts(list) {
    let n = 0;
    for (const c of list || []) {
      const jid = c?.phoneNumber || c?.jid || c?.id;
      if (addContact(jid, c?.name || c?.notify || c?.verifiedName || "")) n++;
    }
    return n;
  }

  function contacts() {
    return Object.keys(state.contacts);
  }

  function addPost({ id, key = null, kind, preview, audience, at = null, source = "site" }) {
    if (!id || hasPost(id)) return;
    state.posts.unshift({ id, at: at || now(), kind, preview: String(preview || "").slice(0, 80), audience: audience || 0, source, key: key && { remoteJid: key.remoteJid, fromMe: true, id: key.id, participant: key.participant || undefined }, viewers: {} });
    state.posts.sort((a, b) => b.at - a.at);
    prune();
    save();
  }

  function prune() {
    const t = now();
    state.posts = state.posts.filter((p) => t - p.at < KEEP_MS).slice(0, MAX_POSTS);
  }

  const hasPost = (id) => Boolean(id && state.posts.some((p) => p.id === id));

  function addView(id, viewer, atMs) {
    const post = state.posts.find((p) => p.id === id);
    if (!post || !viewer || viewer === STATUS_JID || post.viewers[viewer]) return false;
    post.viewers[viewer] = atMs || now();
    return true;
  }

  // וואטסאפ מדווח צפייה בסטטוס בשתי צורות (תלוי בגרסה): message-receipt.update עם userJid,
  // או messages.update שבו remoteJid הוא הצופה עצמו. מזהים לפי מזהה ההודעה של הסטטוס, לא לפי הצ'אט
  /** message-receipt.update: [{ key, receipt: { userJid, readTimestamp, receiptTimestamp } }] */
  function onReceipts(updates) {
    let changed = false;
    for (const u of updates || []) {
      if (!hasPost(u?.key?.id)) continue;
      const readAt = Number(u.receipt?.readTimestamp || u.receipt?.playedTimestamp || 0);
      if (!readAt) continue; // רק "נמסר", לא נצפה
      const viewer = u.receipt?.userJid || u.key.participant || (u.key.remoteJid !== STATUS_JID ? u.key.remoteJid : null);
      if (addView(u.key.id, viewer, readAt * 1000)) changed = true;
    }
    if (changed) save();
    return changed;
  }

  /** messages.update: status 4 = נקרא, 5 = הופעל (סרטון/הקלטה) */
  function onMessageUpdates(updates) {
    let changed = false;
    for (const u of updates || []) {
      if (!hasPost(u?.key?.id) || Number(u.update?.status) < 4) continue;
      const viewer = u.key.participant || (u.key.remoteJid !== STATUS_JID ? u.key.remoteJid : null);
      if (addView(u.key.id, viewer, now())) changed = true;
    }
    if (changed) save();
    return changed;
  }

  const keyOf = (id) => state.posts.find((p) => p.id === id)?.key || null;

  // נשאר ברשימה עם סימון "נמחק" (ואפשר למחוק שוב אם עדיין מופיע בוואטסאפ)
  function markDeleted(id) {
    const post = state.posts.find((p) => p.id === id);
    if (!post) return false;
    post.deletedAt = now();
    save();
    return true;
  }

  function removePost(id) {
    const before = state.posts.length;
    state.posts = state.posts.filter((p) => p.id !== id);
    if (state.posts.length !== before) save();
    return state.posts.length !== before;
  }

  // nameOf(jid) -> { phone, name } (מזהי LID מתורגמים למספר אם אפשר)
  function list(nameOf = () => null) {
    prune();
    return state.posts.map((p) => {
      const viewers = Object.entries(p.viewers)
        .map(([jid, at]) => {
          const who = nameOf(jid) || {};
          const phone = who.phone || phoneOfJid(jid);
          return { phone, name: who.name || state.contacts[phone]?.name || "", at };
        })
        .sort((a, b) => b.at - a.at);
      return { id: p.id, at: p.at, kind: p.kind, preview: p.preview, audience: p.audience, source: p.source || "site", deletedAt: p.deletedAt || null, views: viewers.length, viewers, live: !p.deletedAt && now() - p.at < 24 * 60 * 60 * 1000 };
    });
  }

  // משיכת אנשי הקשר מוואטסאפ: מתי הצליחה לאחרונה וכמה ניסיונות היו
  function syncInfo() {
    return { ...state.sync };
  }
  function noteSync(patch) {
    state.sync = { ...state.sync, ...patch };
    save();
  }

  return { addContact, addContacts, contacts, addPost, hasPost, keyOf, markDeleted, addView: (id, viewer, at) => { const ok = addView(id, viewer, at); if (ok) save(); return ok; }, removePost, onReceipts, onMessageUpdates, list, syncInfo, noteSync, _state: state };
}

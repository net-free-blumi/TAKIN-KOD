// broadcast-media.js - קבצים להודעת תפוצה מהאתר (תמונה / סרטון / קול / קובץ), והשליחה עצמה לנהגים.
//
// ההעלאה בחלקים קטנים (עד 4MB לחלק), כי האתר עובר דרך פרוקסי שמגביל גודל בקשה.
// תמונה נשלחת כתמונה וסרטון כסרטון (לא כקובץ), עם הטקסט ככיתוב.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const MAX_FILE_BYTES = 64 * 1024 * 1024;
export const MAX_CHUNK_BYTES = 4 * 1024 * 1024;
export const MAX_FILES = 10;
const MAX_CHUNKS = Math.ceil(MAX_FILE_BYTES / (1024 * 1024)); // גם חלקים של 1MB נכנסים
const KEEP_MS = 12 * 60 * 60 * 1000;
const ID_RE = /^[a-f0-9]{16,40}$/;

// סוג ההודעה בוואטסאפ לפי סוג הקובץ
export function kindOf(mime = "", name = "") {
  const m = String(mime).toLowerCase();
  const ext = path.extname(String(name)).toLowerCase();
  if (/^image\/(jpeg|jpg|png|webp)$/.test(m) || [".jpg", ".jpeg", ".png", ".webp"].includes(ext)) return "image";
  // וואטסאפ מנגן בתוך הצ'אט רק MP4 / MOV / 3GP. webm ו-mkv יוצאים כקובץ
  if (/^video\/(mp4|quicktime|3gpp|x-m4v)$/.test(m) || [".mp4", ".mov", ".3gp", ".m4v"].includes(ext)) return "video";
  if (m.startsWith("audio/") || [".mp3", ".ogg", ".opus", ".m4a", ".aac", ".wav"].includes(ext)) return "audio";
  return "document";
}

const MIME_BY_EXT = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
  ".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/quicktime", ".3gp": "video/3gpp", ".webm": "video/webm", ".mkv": "video/x-matroska",
  ".mp3": "audio/mpeg", ".ogg": "audio/ogg; codecs=opus", ".opus": "audio/ogg; codecs=opus", ".m4a": "audio/mp4", ".aac": "audio/aac", ".wav": "audio/wav",
  ".pdf": "application/pdf",
};
const mimeOf = (mime, name) => {
  const m = String(mime || "").trim().toLowerCase();
  if (m && m !== "application/octet-stream") return m.slice(0, 100);
  return MIME_BY_EXT[path.extname(String(name)).toLowerCase()] || "application/octet-stream";
};
const safeName = (name) =>
  String(name || "קובץ").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/\s+/g, " ").trim().slice(0, 120) || "קובץ";

export function createBroadcastMedia({ dir = path.join(os.tmpdir(), "nahagim-broadcast") } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const uploads = new Map(); // id -> { name, mime, total, size, parts: Map(index -> buffer), at }
  const ready = new Map(); // id -> meta
  const fileOf = (id) => path.join(dir, `${id}.bin`);

  function cleanup(now = Date.now()) {
    for (const [id, u] of uploads) if (now - u.at > KEEP_MS) uploads.delete(id);
    for (const [id, meta] of ready) {
      if (now - meta.at > KEEP_MS) {
        ready.delete(id);
        fs.rm(fileOf(id), { force: true }, () => {});
      }
    }
  }

  // חלק אחד של קובץ. מחזיר { done, media } כשכל החלקים הגיעו
  function saveChunk({ id, index, total, name, mime, size }, buffer) {
    cleanup();
    id = String(id || "");
    index = Number(index);
    total = Number(total);
    size = Number(size);
    if (!ID_RE.test(id)) throw new Error("מזהה העלאה לא תקין");
    if (!Number.isInteger(total) || total < 1 || total > MAX_CHUNKS) throw new Error("מספר חלקים לא תקין");
    if (!Number.isInteger(index) || index < 0 || index >= total) throw new Error("חלק לא תקין");
    if (!Number.isFinite(size) || size < 1 || size > MAX_FILE_BYTES) throw new Error(`הקובץ גדול מדי (עד ${MAX_FILE_BYTES / 1024 / 1024}MB)`);
    if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > MAX_CHUNK_BYTES) throw new Error("חלק ריק או גדול מדי");
    if (ready.has(id)) return { done: true, media: ready.get(id) };

    let u = uploads.get(id);
    if (!u) {
      u = { name: safeName(name), mime: mimeOf(mime, name), total, size, parts: new Map(), at: Date.now() };
      uploads.set(id, u);
    }
    if (u.total !== total || u.size !== size) throw new Error("החלקים לא שייכים לאותו קובץ");
    u.parts.set(index, Buffer.from(buffer));
    u.at = Date.now();
    const got = [...u.parts.values()].reduce((n, b) => n + b.length, 0);
    if (got > size) {
      uploads.delete(id);
      throw new Error("הקובץ גדול מהגודל שהוצהר");
    }
    if (u.parts.size < total) return { done: false, received: u.parts.size, total };
    if (got !== size) {
      uploads.delete(id);
      throw new Error("הקובץ לא הגיע בשלמותו. נסה להעלות שוב");
    }
    const data = Buffer.concat([...Array(total).keys()].map((i) => u.parts.get(i)));
    fs.writeFileSync(fileOf(id), data);
    uploads.delete(id);
    const meta = { id, name: u.name, mime: u.mime, size, kind: kindOf(u.mime, u.name), at: Date.now() };
    ready.set(id, meta);
    return { done: true, media: meta };
  }

  function get(id) {
    const meta = ready.get(String(id || ""));
    if (!meta || !fs.existsSync(fileOf(meta.id))) return null;
    return { ...meta, path: fileOf(meta.id) };
  }

  function remove(id) {
    ready.delete(id);
    fs.rm(fileOf(id), { force: true }, () => {});
  }

  return { saveChunk, get, remove, cleanup };
}

// תוכן הודעת וואטסאפ לקובץ אחד. caption רק למה שתומך בכיתוב
// thumb: תמונה קטנה (JPEG) שהאתר מכין, כי בשרת אין ffmpeg להפקת תמונה מסרטון
export function contentFor(media, buffer, caption = "", thumb = null) {
  const c = caption ? { caption } : {};
  const t = thumb ? { jpegThumbnail: thumb } : {};
  if (media.kind === "image") return { image: buffer, mimetype: media.mime, ...c, ...t };
  // סרטון מאייפון (MOV) נשלח כ-MP4, כדי שיתנגן בתוך הצ'אט
  if (media.kind === "video") return { video: buffer, mimetype: /quicktime|x-m4v/.test(media.mime) ? "video/mp4" : media.mime, ...c, ...t };
  if (media.kind === "audio") return { audio: buffer, mimetype: media.mime };
  return { document: buffer, mimetype: media.mime, fileName: media.name, ...c };
}

// ההודעות לנהג אחד, לפי הסדר: הטקסט הולך ככיתוב של הקובץ הראשון שתומך בכיתוב.
// בלי קובץ כזה, הטקסט יוצא לפני הקבצים
export function planMessages(message, media = []) {
  const text = String(message || "").trim();
  const first = media.findIndex((m) => m.kind !== "audio");
  const plan = [];
  if (text && (first !== 0)) plan.push({ text });
  media.forEach((m, i) => plan.push({ media: m, caption: text && i === 0 && first === 0 ? text : "" }));
  return plan;
}

// שליחה לכל הנהגים, אחד אחרי השני. כל קובץ נקרא מהדיסק פעם אחת
export async function runBroadcast({ sock, targets, message, media = [], jidOf, delayMs = 600, onProgress = () => {}, onSent = () => {}, readFile = fs.readFileSync }) {
  const buffers = new Map(media.map((m) => [m.id, readFile(m.path)]));
  const plan = planMessages(message, media);
  if (!plan.length) throw new Error("אין מה לשלוח");
  const result = { total: targets.length, sentCount: 0, failedCount: 0, recipients: [] };
  for (const driver of targets) {
    const phone = driver.phone;
    try {
      for (const step of plan) {
        const content = step.text ? { text: step.text } : contentFor(step.media, buffers.get(step.media.id), step.caption, step.media.thumb || null);
        await sock.sendMessage(jidOf(phone), content);
      }
      result.sentCount++;
      result.recipients.push({ phone, name: driver.name || "נהג", status: "sent" });
      onSent(driver);
    } catch (err) {
      result.failedCount++;
      result.recipients.push({ phone, name: driver.name || "נהג", status: "failed", error: err.message });
    }
    onProgress({ ...result });
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
  }
  return result;
}

// סטטוס בוואטסאפ של הבוט: כל קובץ הוא סטטוס אחד, והטקסט כיתוב של הראשון.
// בלי קבצים: סטטוס טקסט על רקע צבעוני. רק הנהגים שנבחרו רואים אותו (statusJidList)
export const STATUS_JID = "status@broadcast";
export const STATUS_COLORS = ["#0F766E", "#1D4ED8", "#7C3AED", "#B91C1C", "#C2410C", "#111827"];

export function planStatus(message, media = []) {
  const text = String(message || "").trim();
  const usable = media.filter((m) => m.kind === "image" || m.kind === "video" || m.kind === "audio");
  if (usable.length !== media.length) throw new Error("לסטטוס אפשר לצרף רק תמונות, סרטונים והקלטות (לא קבצים)");
  if (!usable.length) return text ? [{ text }] : [];
  const captionAt = usable.findIndex((m) => m.kind !== "audio");
  const steps = usable.map((m, i) => ({ media: m, caption: i === captionAt ? text : "" }));
  // יש רק הקלטות: הטקסט יוצא כסטטוס טקסט נפרד
  if (text && captionAt === -1) steps.unshift({ text });
  return steps;
}

// audience: המספרים שיראו את הסטטוס (אנשי הקשר של הבוט). בלי audience - הנהגים שנבחרו (targets).
// selfJid: הבוט עצמו, כדי שהסטטוס יופיע גם בוואטסאפ שבטלפון של הבוט
export async function runStatus({ sock, targets = [], audience = null, selfJid = null, message, media = [], color, onProgress = () => {}, readFile = fs.readFileSync }) {
  const plan = planStatus(message, media);
  if (!plan.length) throw new Error("אין מה להעלות");
  const phones = audience && audience.length ? audience : targets.map((t) => t.phone);
  const statusJidList = [...new Set([...phones.map((p) => `${p}@s.whatsapp.net`), ...(selfJid ? [selfJid] : [])])];
  if (!statusJidList.length) throw new Error("אין אנשי קשר שיראו את הסטטוס");
  const backgroundColor = STATUS_COLORS.includes(color) ? color : STATUS_COLORS[0];
  const total = phones.length;
  const result = { total, sentCount: 0, failedCount: 0, recipients: [], items: plan.length, posted: 0, posts: [] };
  for (const step of plan) {
    const content = step.text
      ? { text: step.text }
      : contentFor(step.media, readFile(step.media.path), step.caption, step.media.thumb || null);
    const options = step.text ? { statusJidList, backgroundColor, font: 1 } : { statusJidList };
    // וואטסאפ לפעמים דוחה זמנית את הכנת השליחה (not-acceptable / rate-overlimit), למשל רגע אחרי חיבור מחדש.
    // הדחייה קורית לפני שמשהו נשלח, אז בטוח לנסות שוב: עד 2 ניסיונות נוספים (אחרי 5 ו-15 שניות)
    let sent;
    for (let attempt = 0; ; attempt++) {
      try {
        sent = await sock.sendMessage(STATUS_JID, content, options);
        break;
      } catch (err) {
        if (attempt >= 2 || !/not-acceptable|rate-overlimit/i.test(String(err?.message || ""))) throw err;
        await new Promise((r) => setTimeout(r, attempt === 0 ? 5000 : 15000));
      }
    }
    result.posted++;
    result.posts.push({ id: sent?.key?.id || null, key: sent?.key || null, kind: step.text ? "text" : step.media.kind, preview: step.text || step.caption || "" });
    onProgress({ ...result, sentCount: Math.round((result.posted / plan.length) * total) });
  }
  result.sentCount = total;
  result.recipients = targets.map((t) => ({ phone: t.phone, name: t.name || "נהג", status: "sent" }));
  return result;
}

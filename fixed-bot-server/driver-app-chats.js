// 30 הצ'אטים הפרטיים האחרונים מהוואטסאפ המקושר של הנהג.
//
// כללים שאסור לשבור:
// 1. רק סשן שהחשבון המחובר בו הוא בדיוק המספר של הנהג מהטוקן.
// 2. כלום לא נשמר עד שהנהג אישר מהוואטסאפ שלו. אין קבוצות, סטטוסים וערוצים.
// 3. תוכן הודעות יוצא מהשרת רק בערוץ המוצפן, ולעולם לא נכתב ללוג.
// 4. שליחה רק לצ'אט קיים או לסדרן של נסיעה של אותו נהג.
import crypto from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { AppError } from "./driver-app-auth.js";
import { CONFIRM_RE, agree, open, seal } from "./driver-app-secure.js";
import { repackOpus } from "./ogg-opus.js";

export const MAX_CHATS = 30;
// נשמרות עד 300 הודעות לצ'אט. בכל סנכרון יוצאות רק 80 האחרונות, והישנות נטענות בלחיצה ("older")
export const MAX_MESSAGES = 300;
export const PAGE_MESSAGES = 80;
// תמונה קטנה רק ל-100 ההודעות האחרונות, כדי שהקובץ בשרת לא יגדל. הישנות נטענות מוואטסאפ בלחיצה
const THUMB_MESSAGES = 100;
const MAX_TEXT = 4000;
const MAX_WAIT_SEC = 18;
const PAIR_TTL = 10 * 60 * 1000;
const CLOCK_SKEW = 5 * 60 * 1000;
const SENDS_PER_MINUTE = 20;
const SAVE_DELAY_MS = 4000;
const LID_RETRY_MS = 30 * 60 * 1000;
// מדיה (תמונה, סרטון, מדבקה): עוברת בחלקים בערוץ המוצפן. חלק = כפולה של 3, כדי שה-base64 יתחבר נקי
export const MEDIA_PART = 3 * 349525; // ~1MB
export const MAX_MEDIA_BYTES = 40 * 1024 * 1024;
const MEDIA_CACHE_BYTES = 120 * 1024 * 1024;
const MEDIA_CACHE_MS = 10 * 60 * 1000;
const MEDIA_TIMEOUT_MS = 60 * 1000;
// קובץ שהנהג שולח מהאפליקציה: עד 16MB (המגבלה של וואטסאפ לסרטון)
export const MAX_UPLOAD_BYTES = 16 * 1024 * 1024;
const MAX_UPLOAD_PARTS = Math.ceil(MAX_UPLOAD_BYTES / MEDIA_PART);
const UPLOAD_TTL_MS = 10 * 60 * 1000;

/** מה שולחים בוואטסאפ: תמונה ותמונה, סרטון כסרטון, כל השאר כקובץ עם השם שלו */
// עוצמת ההקלטה כמו בוואטסאפ: עד 64 ערכים 0-100, מהטלפון (base64)
function waveformOf(value) {
  if (typeof value !== "string" || !value) return undefined;
  const bytes = Buffer.from(value, "base64");
  if (!bytes.length || bytes.length > 128) return undefined;
  return Uint8Array.from(bytes, (v) => Math.min(100, v));
}

// הודעה קולית: Ogg/Opus מאנדרואיד נארז מחדש, אחרת וואטסאפ אצל המקבל לא מנגן (ogg-opus.js)
function voiceContent(buffer, type, waveform) {
  const wave = waveformOf(waveform);
  const extra = wave ? { waveform: wave } : {};
  if (type !== "audio/ogg") return { audio: buffer, mimetype: type, ptt: true, ...extra };
  try {
    const fixed = repackOpus(buffer);
    return { audio: fixed.buffer, mimetype: "audio/ogg; codecs=opus", ptt: true, seconds: fixed.seconds, ...extra };
  } catch {
    return { audio: buffer, mimetype: "audio/ogg; codecs=opus", ptt: true, ...extra };
  }
}

export function uploadContent(buffer, { mime, name, caption, voice, waveform } = {}) {
  const type = String(mime || "").toLowerCase().split(";")[0].trim();
  const fileName = String(name || "קובץ").replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 120) || "קובץ";
  const text = String(caption || "").trim().slice(0, 1000);
  const withCaption = text ? { caption: text } : {};
  if (/^image\/(jpeg|png|webp)$/.test(type)) return { image: buffer, mimetype: type, ...withCaption };
  if (/^video\/(mp4|3gpp|quicktime)$/.test(type)) return { video: buffer, mimetype: type, ...withCaption };
  // הקלטה מהאפליקציה: הודעה קולית כמו בוואטסאפ (Opus ב-Ogg, או AAC בטלפונים ישנים)
  if (voice && /^audio\/(ogg|mp4|aac|mpeg)$/.test(type)) return voiceContent(buffer, type, waveform);
  return { document: buffer, mimetype: /^[\w.+-]+\/[\w.+-]+$/.test(type) ? type : "application/octet-stream", fileName, ...withCaption };
}
const MAX_THUMB = 16 * 1024;
const MAX_STICKER_THUMB = 64 * 1024;
// ptvMessage = הודעת וידאו עגולה
const MEDIA_TYPES = { imageMessage: "image", videoMessage: "video", ptvMessage: "video", stickerMessage: "sticker", audioMessage: "audio" };
// במדבקות וואטסאפ שולח לפעמים url מזויף (https://a.whatsapp.net) ו-Baileys לוקח ממנו את השרת.
// נשמרת רק כתובת של שרתי המדיה; בלי url ההורדה הולכת לפי directPath לשרת הרגיל
const mediaUrl = (url) => (/^https:\/\/mmg[\w.-]*\.whatsapp\.net\//.test(String(url || "")) ? String(url) : undefined);

const PHONE_RE = /(?<![\d+])(?:\+?972[\s-]?|0)(?:5\d|7\d|[23489])(?:[\s-]?\d){7}(?!\d)/g;

export function findPhones(text) {
  const found = (String(text || "").match(PHONE_RE) || []).map((raw) => raw.replace(/\D/g, "").replace(/^972/, "0").replace(/^00/, "0"));
  return [...new Set(found)];
}

/** צ'אט פרטי בלבד, בלי מספר המכשיר. כל דבר אחר מחזיר null */
export function privateJid(jid) {
  const found = /^(\d{5,20})(?::\d+)?@(s\.whatsapp\.net|lid|bot)$/.exec(String(jid || ""));
  return found && found[1] !== "0" ? `${found[1]}@${found[2]}` : null;
}

const accountOf = (sock) => /^(\d+)(?::\d+)?@s\.whatsapp\.net$/.exec(sock?.user?.id || "")?.[1] || null;
const seconds = (value) => Number(typeof value?.toNumber === "function" ? value.toNumber() : value) || 0;

const VIEW_ONCE = ["viewOnceMessage", "viewOnceMessageV2", "viewOnceMessageV2Extension"];
// עטיפות שבתוכן יש הודעה רגילה. lottieStickerMessage = מדבקה מהסוג החדש (מונפשת)
const WRAPPERS = [
  "ephemeralMessage", ...VIEW_ONCE, "documentWithCaptionMessage", "deviceSentMessage", "editedMessage",
  "lottieStickerMessage", "associatedChildMessage", "groupMentionedMessage", "botForwardedMessage",
];

function unwrap(message) {
  let m = message;
  for (let i = 0; i < 8 && m; i++) {
    const field = WRAPPERS.find((k) => m[k]?.message);
    if (!field) break;
    m = m[field].message;
  }
  return m;
}

/** הודעה חד פעמית (תמונה, סרטון או הקלטה) */
function isViewOnce(message) {
  let m = message;
  for (let i = 0; i < 8 && m; i++) {
    if (VIEW_ONCE.some((k) => m[k])) return true;
    const field = WRAPPERS.find((k) => m[k]?.message);
    if (!field) break;
    m = m[field].message;
  }
  return Boolean(m && ["imageMessage", "videoMessage", "audioMessage"].some((k) => m[k]?.viewOnce));
}

// וואטסאפ לא שולח את התוכן של הודעה חד פעמית למכשיר מקושר (כמו הבוט): מגיע רק סימן (key.isViewOnce)
export const VIEW_ONCE_TEXT = "👁️ הודעה חד פעמית\nנפתחת רק בוואטסאפ בטלפון";

const b64 = (value) => (value && value.length ? Buffer.from(value).toString("base64") : undefined);
const num = (value) => Number(typeof value?.toNumber === "function" ? value.toNumber() : value) || 0;

/** תמונה, סרטון או מדבקה: מה מציגים, ומה צריך כדי להוריד מוואטסאפ (נשאר בשרת) */
export function describeMedia(message) {
  const m = unwrap(message);
  if (!m) return null;
  const field = Object.keys(MEDIA_TYPES).find((k) => m[k]);
  if (!field) return null;
  const media = m[field];
  const kind = MEDIA_TYPES[field];
  const mime = String(media.mimetype || (kind === "video" ? "video/mp4" : kind === "sticker" ? "image/webp" : kind === "audio" ? "audio/ogg" : "image/jpeg")).split(";")[0];
  // מדבקה מהסוג החדש (Lottie) לא מוצגת בדפדפן: מציגים את התמונה הקטנה שלה. בלעדיה נשארת התווית
  if (kind === "sticker" && (media.isLottie || !/^image\//.test(mime))) {
    const png = media.pngThumbnail;
    if (!png?.length || png.length > MAX_STICKER_THUMB) return null;
    return { show: { kind, mime: "image/png", still: true, thumb: b64(png) }, src: null };
  }
  if (!media.directPath && !media.url) return null;
  if (!media.mediaKey?.length) return null;
  const show = { kind, mime };
  const width = num(media.width);
  const height = num(media.height);
  if (width > 0 && height > 0) Object.assign(show, { w: width, h: height });
  const size = num(media.fileLength);
  if (size > 0) show.size = size;
  if ((kind === "video" || kind === "audio") && num(media.seconds) > 0) show.seconds = num(media.seconds);
  if (kind === "audio" && media.ptt) show.voice = true;
  // פסי העוצמה של הודעה קולית, כמו בוואטסאפ
  if (kind === "audio" && media.waveform?.length && media.waveform.length <= 128) show.wave = b64(media.waveform);
  if (kind === "sticker" && media.isAnimated) show.animated = true;
  const thumb = kind !== "sticker" && media.jpegThumbnail?.length && media.jpegThumbnail.length <= MAX_THUMB ? b64(media.jpegThumbnail) : undefined;
  if (thumb) show.thumb = thumb;
  if (media.caption) show.caption = String(media.caption).slice(0, 1000);
  if (isViewOnce(message)) show.caption = ["👁️ חד פעמית", show.caption].filter(Boolean).join("\n");
  const src = {
    field,
    url: mediaUrl(media.url),
    directPath: media.directPath || undefined,
    mediaKey: b64(media.mediaKey),
    fileEncSha256: b64(media.fileEncSha256),
    fileSha256: b64(media.fileSha256),
    mediaKeyTimestamp: num(media.mediaKeyTimestamp) || undefined,
    mimetype: media.mimetype || undefined,
    fileLength: size || undefined,
  };
  return { show, src };
}

/** הודעה שאפשר להוריד ממנה את הקובץ, בצורה ש-Baileys מכיר */
export function mediaMessageOf(src) {
  const buf = (v) => (v ? Buffer.from(v, "base64") : undefined);
  return {
    [src.field]: {
      url: mediaUrl(src.url),
      directPath: src.directPath,
      mediaKey: buf(src.mediaKey),
      fileEncSha256: buf(src.fileEncSha256),
      fileSha256: buf(src.fileSha256),
      mediaKeyTimestamp: src.mediaKeyTimestamp,
      mimetype: src.mimetype,
      fileLength: src.fileLength,
    },
  };
}

async function baileysDownload(sock, key, src) {
  const { downloadMediaMessage } = await import("@whiskeysockets/baileys");
  const silent = { level: "silent", child: () => silent, trace() {}, debug() {}, info() {}, warn() {}, error() {}, fatal() {} };
  return downloadMediaMessage({ key, message: mediaMessageOf(src) }, "buffer", {}, {
    logger: silent,
    // קישור שפג תוקפו: מבקשים מוואטסאפ להעלות מחדש
    reuploadRequest: (msg) => sock.updateMediaMessage(msg),
  });
}

// wa.me/972..., api.whatsapp.com/send?phone=... -> 972...
export function waLinkPhone(url) {
  const m = /(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?phone=|whatsapp:\/\/send\?phone=)\+?(\d{9,15})/i.exec(String(url || ""));
  return m ? (m[1].startsWith("0") ? `972${m[1].slice(1)}` : m[1]) : undefined;
}

const MAX_WA_BUTTONS = 24;
const parseJson = (s) => {
  try {
    return JSON.parse(s || "{}") || {};
  } catch {
    return {};
  }
};

/**
 * הכפתורים של כרטיס מהבוט (nativeFlow) בפורמט של כפתורי הבוט בטלגרם באפליקציה: [[{ t, k, r, c, i?, u? }]]
 * k: "c" = לחיצה (נשלח i לבוט, כמו הקלדה), "u" = קישור, "y" = העתקה.
 * תפריט נפתח: כשהוא לבד, כל שורה היא כפתור. ליד כפתורים אחרים, כפתור אחד שפותח את התפריט ("תפריט")
 */
export function waButtons(nativeButtons) {
  if (!Array.isArray(nativeButtons) || !nativeButtons.length) return undefined;
  const flat = [];
  const others = nativeButtons.filter((b) => b?.name !== "single_select").length;
  for (const b of nativeButtons) {
    const p = parseJson(b?.buttonParamsJson);
    if (b?.name === "quick_reply" && p.id) flat.push({ t: p.display_text || p.id, k: "c", i: String(p.id) });
    else if (b?.name === "cta_url" && /^https:\/\/\S{3,500}$/i.test(String(p.url || ""))) flat.push({ t: p.display_text || "קישור", k: "u", u: String(p.url) });
    else if (b?.name === "cta_copy" && p.copy_code) flat.push({ t: p.display_text || "העתק", k: "y", u: String(p.copy_code).slice(0, 500) });
    else if (b?.name === "single_select") {
      const rows = (p.sections || []).flatMap((s) => s?.rows || []).filter((r) => r?.id);
      if (others) flat.push({ t: `☰ ${p.title || "תפריט"}`, k: "c", i: "תפריט" });
      else for (const r of rows) flat.push({ t: r.title || r.id, k: "c", i: String(r.id) });
    }
  }
  const out = flat.slice(0, MAX_WA_BUTTONS).map((b, r) => [{ ...b, t: String(b.t).slice(0, 60), r, c: 0 }]);
  return out.length ? out : undefined;
}

// *מודגש* של וואטסאפ: האפליקציה מציגה טקסט רגיל, אז בלי הכוכביות
export const plainWaText = (text) => String(text || "").replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,:!?]|$)/g, "$1$2");

/** מה מציגים בבועה. null = הודעת מערכת שלא מציגים */
export function describeMessage(message) {
  const m = unwrap(message);
  if (!m) return null;
  const media = (label, caption) => ({ text: caption ? `${label}\n${caption}` : label });
  const contacts = m.contactsArrayMessage?.contacts || (m.contactMessage ? [m.contactMessage] : null);
  if (contacts) {
    // כל איש קשר בשורה: השם והמספר, כדי לראות את המספר בלי לפתוח (גם בכרטיס ששלחת)
    const phonesOf = (c) => findPhones(String(c.vcard || "").split(/\r?\n/).filter((l) => /TEL/i.test(l)).map((l) => l.slice(l.lastIndexOf(":") + 1)).join(" , "));
    const lines = contacts.map((c) => [c.displayName || "איש קשר", ...phonesOf(c)].join(" · "));
    return {
      text: `👤 ${lines.join("\n👤 ") || "איש קשר"}`,
      phones: [...new Set(contacts.flatMap(phonesOf))],
    };
  }
  const location = m.locationMessage || m.liveLocationMessage;
  if (location) {
    const point = { lat: Number(location.degreesLatitude), lng: Number(location.degreesLongitude) };
    return {
      text: `📍 ${[location.name, location.address].filter(Boolean).join(", ") || "מיקום"}`,
      ...(Number.isFinite(point.lat) && Number.isFinite(point.lng) ? { location: point } : {}),
    };
  }
  if (m.conversation) return { text: m.conversation };
  if (m.extendedTextMessage?.text) {
    const quoted = unwrap(m.extendedTextMessage.contextInfo?.quotedMessage);
    const quote = quoted?.conversation || quoted?.extendedTextMessage?.text;
    return { text: m.extendedTextMessage.text, ...(quote ? { quote: String(quote).slice(0, 160) } : {}) };
  }
  // רק תמונה / סרטון / הקלטה חד פעמיים. הבוט עוטף כרטיסי נסיעה (כפתורים) ב-viewOnceMessage כדי שהכפתורים יוצגו בטלפון:
  // הם לא חד פעמיים, והטקסט שלהם מוצג כרגיל (למטה)
  if (isViewOnce(message) && (m.imageMessage || m.videoMessage || m.audioMessage)) {
    const label = m.imageMessage ? "📷 תמונה חד פעמית" : m.videoMessage ? "🎥 סרטון חד פעמי" : m.audioMessage ? "🎤 הקלטה חד פעמית" : "👁️ הודעה חד פעמית";
    return media(label, "נפתחת רק בוואטסאפ בטלפון");
  }
  if (m.imageMessage) return media("📷 תמונה", m.imageMessage.caption);
  if (m.videoMessage) return media("🎥 סרטון", m.videoMessage.caption);
  if (m.ptvMessage) return media("🎥 הודעת וידאו");
  if (m.audioMessage) return media(m.audioMessage.ptt ? "🎤 הודעה קולית" : "🎵 קובץ שמע");
  if (m.documentMessage) return media(`📄 ${m.documentMessage.fileName || "מסמך"}`, m.documentMessage.caption);
  if (m.stickerMessage) return media(m.stickerMessage.isLottie ? "🙂 מדבקה מונפשת" : "🙂 מדבקה");
  if (m.stickerPackMessage) return media(`🙂 חבילת מדבקות${m.stickerPackMessage.name ? `: ${m.stickerPackMessage.name}` : ""}`, "נפתחת בוואטסאפ בטלפון");
  const poll = m.pollCreationMessage || m.pollCreationMessageV2 || m.pollCreationMessageV3 || m.pollCreationMessageV5;
  if (poll) return { text: [`📊 סקר: ${poll.name || ""}`.trim(), ...(poll.options || []).map((o) => `• ${o.optionName || ""}`)].join("\n") };
  if (m.eventMessage) return media(`📅 ${m.eventMessage.name || "אירוע"}`, m.eventMessage.description);
  const interactive = m.interactiveMessage?.body?.text;
  const flowButtons = waButtons(m.interactiveMessage?.nativeFlowMessage?.buttons);
  if (interactive && flowButtons) return { text: interactive, buttons: flowButtons };
  const text =
    interactive || m.buttonsMessage?.contentText || m.listMessage?.description ||
    m.templateMessage?.hydratedTemplate?.hydratedContentText || m.templateMessage?.hydratedFourRowTemplate?.hydratedContentText ||
    m.buttonsResponseMessage?.selectedDisplayText || m.listResponseMessage?.title || m.templateButtonReplyMessage?.selectedDisplayText ||
    m.interactiveResponseMessage?.body?.text;
  return text ? { text } : null;
}

const ACTIVE_CHAT_MS = 3 * 60 * 60 * 1000;

/** אימוג'י של תגובה: עד 16 תווים בלי אותיות ומספרים. "" = הסרה, null = לא תקין */
export function cleanEmoji(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  if (text.length > 16 || /[\p{L}\p{N}\s<>]/u.test(text)) return null;
  return text;
}

// בצ'אט פרטי יש רק שני צדדים: me (הנהג) ו-them (השני). כל צד שם תגובה אחת
function setReaction(message, who, emoji) {
  const next = { ...(message.reactions || {}) };
  if (emoji) next[who] = emoji;
  else delete next[who];
  if (Object.keys(next).length) message.reactions = next;
  else delete message.reactions;
}

// acceptPrivate(phone): האם לשמור עכשיו הודעות פרטיות (יש חיפוש פעיל, או שהנהג ביקש תמיד)
// צ'אט בטלגרם: בוט של תחנה (נסיעה עם קישור t.me/<בוט>?start=...) - tg:<שם הבוט>,
// או סדרן ששלח נסיעה בקבוצת טלגרם ונשלח לו "תן" בפרטי - tg:u<מזהה>
export const TG_PREFIX = "tg:";
export const telegramChatId = (bot) => {
  const name = String(bot || "").replace(/^@/, "").toLowerCase();
  return /^[a-z][a-z0-9_]{3,40}$/.test(name) ? `${TG_PREFIX}${name}` : null;
};
const isTelegramPerson = (id) => /^tg:u\d+$/.test(String(id || ""));
export const isTelegramChat = (id) => typeof id === "string" && id.startsWith(TG_PREFIX) && telegramChatId(id.slice(TG_PREFIX.length)) === id;
const MAX_TG_BUTTONS = 24;

// כפתורים של בוט טלגרם, כמו שהם נראים בטלגרם: [[{ t: טקסט, k: "c" (כפתור בהודעה) | "k" (מקלדת) }]]
export function cleanTelegramButtons(rows) {
  if (!Array.isArray(rows)) return undefined;
  let count = 0;
  const out = [];
  for (const row of rows.slice(0, 12)) {
    const list = [];
    for (const b of Array.isArray(row) ? row : []) {
      const t = String(b?.t || "").trim().slice(0, 60);
      if (!t || !["c", "k", "u", "w", "y", "x"].includes(b?.k) || count >= MAX_TG_BUTTONS) continue;
      const entry = { t, k: b.k, r: Math.trunc(Number(b.r) || 0), c: Math.trunc(Number(b.c) || 0) };
      // קישור: רק https / tg, בלי רווחים. העתקה: הטקסט להעתקה
      if (b.k === "u") {
        const u = String(b.u || "");
        if (!/^(https:\/\/|tg:\/\/)\S{3,500}$/i.test(u)) entry.k = "x";
        else entry.u = u;
      }
      if (b.k === "y") entry.u = String(b.u || "").slice(0, 500);
      list.push(entry);
      count++;
    }
    if (list.length) out.push(list);
  }
  return out.length ? out : undefined;
}

export function createDriverChats({ dir, isActiveDevice, getSession, getBotPhone, getRide, quoteForRide, getPublishContact = () => null, onPairing = () => {}, onIncoming = () => {}, acceptPrivate = () => true, getSentText = () => null, extraOps = {}, onError, now = Date.now, downloadMedia = baileysDownload, telegram = null }) {
  const pairings = new Map(); // device id -> { phone, key, code, expiresAt }
  const drivers = new Map();
  const dirty = new Set();
  const waiters = new Map();
  const seenNonces = new Map();
  const sendTimes = new Map();
  const watched = new WeakSet();
  const mediaCache = new Map(); // phone|id -> { buffer, at } (לפי סדר שימוש)
  const mediaLoads = new Map(); // phone|id -> Promise, כדי שחלקים במקביל לא יורידו פעמיים
  const uploads = new Map(); // device|upload -> { chat, parts, chunks, size, at }
  let timer = null;

  function read(file, fallback) {
    const full = path.join(dir, file);
    if (!existsSync(full)) return fallback;
    try {
      return JSON.parse(readFileSync(full, "utf8"));
    } catch (err) {
      try { renameSync(full, `${full}.broken-${now()}`); } catch { /* נשאר במקום */ }
      onError(new Error(`chat store unreadable: ${err.name}`));
      return fallback;
    }
  }

  function write(file, data) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const full = path.join(dir, file);
    writeFileSync(`${full}.tmp`, JSON.stringify(data), { encoding: "utf8", mode: 0o600 });
    renameSync(`${full}.tmp`, full);
  }

  const keys = new Map(Object.entries(read("keys.json", {}))); // device id -> { phone, key }
  const saveKeys = () => write("keys.json", Object.fromEntries(keys));

  function data(phone) {
    if (!drivers.has(phone)) drivers.set(phone, read(`chats-${phone}.json`, { rev: now(), chats: {}, aliases: {} }));
    return drivers.get(phone);
  }

  function flush() {
    clearTimeout(timer);
    timer = null;
    for (const phone of dirty) {
      try {
        write(`chats-${phone}.json`, drivers.get(phone));
        dirty.delete(phone);
      } catch (err) {
        onError(new Error(`chat store write failed: ${err.code || err.name}`));
      }
    }
  }

  function changed(phone) {
    const d = data(phone);
    d.rev = Math.max(now(), d.rev + 1);
    dirty.add(phone);
    if (!timer) {
      timer = setTimeout(flush, SAVE_DELAY_MS);
      timer.unref?.();
    }
    for (const waiter of [...waiters.values()]) if (waiter.phone === phone) waiter.finish();
  }

  function forget(deviceId) {
    pairings.delete(deviceId);
    waiters.get(deviceId)?.finish();
    const record = keys.get(deviceId);
    if (!record) return;
    keys.delete(deviceId);
    saveKeys();
    // המכשיר המאושר האחרון יצא: מוחקים את הצ'אטים מהשרת
    if ([...keys.values()].some((r) => r.phone === record.phone)) return;
    drivers.delete(record.phone);
    dirty.delete(record.phone);
    for (const k of [...mediaCache.keys()]) if (k.startsWith(`${record.phone}|`)) mediaCache.delete(k);
    rmSync(path.join(dir, `chats-${record.phone}.json`), { force: true });
  }

  function enabled(phone) {
    let any = false;
    for (const [id, record] of [...keys]) {
      if (record.phone !== phone) continue;
      if (isActiveDevice(id, phone)) any = true;
      else forget(id);
    }
    return any;
  }

  // לחיצה על כפתור של כרטיס מהבוט בצ'אט וואטסאפ: נשלחת לבוט הפקודה של הכפתור, מהוואטסאפ של הנהג (כמו הקלדה)
  async function waPress(device, d, id, args) {
    id = d.aliases[id] || id;
    if (!privateJid(id) || !Object.hasOwn(d.chats, id)) throw new AppError(404, "הצ'אט לא נמצא");
    const message = d.chats[id].messages.find((x) => x.id === String(args.id || "") && !x.me);
    const r = Math.trunc(Number(args.r)), c = Math.trunc(Number(args.c));
    const button = message?.buttons?.flat().find((b) => b.r === r && b.c === c);
    if (!button) throw new AppError(404, "הכפתור כבר לא קיים");
    if (button.k === "u") return { sent: false, url: button.u };
    if (button.k === "y") return { sent: false, copy: button.u || button.t };
    if (button.k !== "c" || !button.i) throw new AppError(400, "את הכפתור הזה פותחים בוואטסאפ");
    const sock = ownSock(device.phone);
    if (!sock) throw new AppError(409, "הוואטסאפ שלך לא מחובר כרגע");
    const recent = (sendTimes.get(device.phone) || []).filter((t) => now() - t < 60000);
    if (recent.length >= SENDS_PER_MINUTE) throw new AppError(429, "יותר מדי הודעות בדקה. נסה עוד רגע.");
    sendTimes.set(device.phone, [...recent, now()]);
    let sent;
    try {
      sent = await sock.sendMessage(id, { text: button.i, linkPreview: null }, { privateChat: true });
    } catch {
      throw new AppError(502, "הלחיצה לא נשלחה. נסה שוב.");
    }
    if (sent?.key?.id && keys.has(device.id)) {
      record(device.phone, sock, {
        key: { ...sent.key, remoteJid: id, fromMe: true },
        message: { conversation: button.t },
        messageTimestamp: Math.floor(now() / 1000),
      }, true, { force: true });
    }
    return { sent: true, answer: "" };
  }

  function ownSock(phone) {
    const session = getSession(phone);
    return session?.status === "connected" && accountOf(session.sock) === phone ? session.sock : null;
  }

  function chatIdFor(d, sock, key) {
    const jid = privateJid(key.remoteJid);
    if (!jid) return null;
    if (!jid.endsWith("@lid")) return jid;
    const me = accountOf(sock);
    // senderPn בהודעה שלי הוא אני, ולכן רק בהודעה נכנסת
    for (const candidate of [key.remoteJidAlt, key.fromMe ? null : key.senderPn]) {
      const pn = privateJid(candidate);
      if (!pn?.endsWith("@s.whatsapp.net") || pn.startsWith(`${me}@`)) continue;
      link(d, jid, pn);
      break;
    }
    return d.aliases[jid] || jid;
  }

  function link(d, lid, pn) {
    d.aliases[lid] = pn;
    const aliases = Object.entries(d.aliases);
    if (aliases.length > 300) delete d.aliases[aliases[0][0]];
    const old = d.chats[lid];
    if (!old) return;
    const chat = (d.chats[pn] ||= { id: pn, name: old.name, at: 0, unread: 0, messages: [] });
    chat.messages = [...chat.messages, ...old.messages].sort((a, b) => a.at - b.at).slice(-MAX_MESSAGES);
    chat.name ||= old.name;
    chat.at = Math.max(chat.at, old.at);
    chat.unread += old.unread;
    delete d.chats[lid];
  }

  // צ'אט שנשמר לפי מספר מוסתר (@lid) מגיע לאפליקציה בלי מספר, ואז אי אפשר למצוא אותו באנשי הקשר.
  // מבקשים מ-Baileys את המספר האמיתי, ברקע ולכל צ'אט לכל היותר פעם בחצי שעה
  const lidTried = new Map(); // phone|lid -> זמן הניסיון האחרון
  function resolveLids(phone) {
    const sock = ownSock(phone);
    const mapping = sock?.signalRepository?.lidMapping;
    if (typeof mapping?.getPNForLID !== "function") return;
    const d = data(phone);
    if (lidTried.size > 2000) lidTried.clear();
    for (const lid of Object.keys(d.chats)) {
      if (!lid.endsWith("@lid") || d.aliases[lid]) continue;
      const k = `${phone}|${lid}`;
      if (now() - (lidTried.get(k) || 0) < LID_RETRY_MS) continue;
      lidTried.set(k, now());
      Promise.resolve()
        .then(() => mapping.getPNForLID(lid))
        .then((found) => {
          const pn = privateJid(found);
          if (!pn?.endsWith("@s.whatsapp.net") || pn.startsWith(`${phone}@`)) return;
          if (drivers.get(phone) !== d || !d.chats[lid]) return;
          link(d, lid, pn);
          changed(phone);
        })
        .catch(() => {});
    }
  }

  function dropOldThumbs(chat) {
    const end = chat.messages.length - THUMB_MESSAGES;
    for (let i = 0; i < end; i++) {
      const media = chat.messages[i].media;
      if (media?.thumb) delete media.thumb;
    }
  }

  const hiddenList = (d) => Object.entries(hiddenOf(d)).map(([id, v]) => ({
    id,
    name: String(v?.name || ""),
    ...(isTelegramChat(id) ? { telegram: true } : { phone: /^(\d+)@s\.whatsapp\.net$/.exec(id)?.[1] || null }),
  }));
  const forPhone = (list) => list.map(({ jid, src, ...message }) => message);

  function chatOf(d, id) {
    return (d.chats[id] ||= { id, name: "", at: now(), unread: 0, messages: [] });
  }

  function trim(d) {
    const ordered = Object.values(d.chats).sort((a, b) => b.at - a.at);
    for (const chat of ordered.slice(MAX_CHATS)) delete d.chats[chat.id];
  }

  // תקלה בבדיקה לא מפילה הודעה: אם לא יודעים, שומרים
  function accepting(phone) {
    try {
      return acceptPrivate(phone) !== false;
    } catch {
      return true;
    }
  }

  // צ'אט שהנהג פעל בו לאחרונה (שלח הודעה, פתח מנסיעה): ממשיכים לקבל ממנו גם בלי חיפוש,
  // כדי שתשובה של סדרן אחרי שהחיפוש נעצר (כתובת, טלפון של לקוח) לא תלך לאיבוד
  function recentlyActive(d, id) {
    const chat = Object.hasOwn(d.chats, id) ? d.chats[id] : null;
    if (!chat) return false;
    const since = now() - ACTIVE_CHAT_MS;
    return (chat.opened || 0) > since || chat.messages.some((x) => x.me && x.at > since);
  }

  // צ'אטים שהנהג בחר בהגדרות לא לראות באפליקציה בכלל (למשל הבוט ששולח לו את כל הנסיעות).
  // לא נשמר מהם כלום ואין התראה. אם הנהג פעל בצ'אט לאחרונה (ביקש נסיעה מהבוט הזה, שלח הודעה) - הוא כן מוצג
  const hiddenOf = (d) => (d.hidden && typeof d.hidden === "object" ? d.hidden : (d.hidden = {}));
  const isHiddenChat = (d, id) => Object.hasOwn(hiddenOf(d), id) && !recentlyActive(d, id);

  function record(phone, sock, m, live, { force = false } = {}) {
    const key = m?.key;
    if (!key?.id || !(m.message || key.isViewOnce) || !privateJid(key.remoteJid)) return;
    const d = data(phone);
    const id = chatIdFor(d, sock, key);
    if (!force && (isHiddenChat(d, id) || (key.remoteJid !== id && isHiddenChat(d, key.remoteJid)))) return;
    const body = unwrap(m.message);

    const protocol = body?.protocolMessage;
    if (protocol?.key?.id) {
      const target = d.chats[id]?.messages.find((x) => x.id === protocol.key.id && x.me === Boolean(key.fromMe));
      if (!target) return;
      if (protocol.type === 0 || protocol.type === "REVOKE") {
        target.text = "ההודעה נמחקה";
        for (const extra of ["phones", "location", "quote", "media", "src", "reactions"]) delete target[extra];
      } else if (protocol.editedMessage) {
        const edited = describeMessage(protocol.editedMessage);
        if (!edited) return;
        target.text = String(edited.text).slice(0, MAX_TEXT);
        if (!target.me) target.phones = findPhones(target.text);
      } else return;
      return changed(phone);
    }

    // תגובת אימוג'י (לייק וכו') על הודעה שכבר בצ'אט. טקסט ריק = התגובה הוסרה
    const reaction = body?.reactionMessage;
    if (reaction?.key?.id) {
      const target = d.chats[id]?.messages.find((x) => x.id === reaction.key.id);
      if (!target) return;
      const who = key.fromMe ? "me" : "them";
      const emoji = cleanEmoji(reaction.text);
      if (emoji === null || (target.reactions?.[who] || "") === emoji) return;
      setReaction(target, who, emoji);
      return changed(phone);
    }

    // הודעת כפתורים של הבוט (כרטיס נסיעה) מגיעה למכשיר מקושר כמו חד פעמית, בלי תוכן. הבוט יודע מה שלח באותו מזהה:
    // מציגים את הטקסט שלו. בלי טקסט ידוע מהבוט - לא מציגים כלום (לא תווית מטעה של "חד פעמית")
    let shown;
    if (m.message) shown = describeMessage(m.message);
    else {
      const sent = getSentText(key.id);
      const botPhone = String(getBotPhone() || "");
      const fromBot = !key.fromMe && botPhone && [id, key.remoteJid, key.remoteJidAlt, key.senderPn].some((j) => String(j || "").startsWith(`${botPhone}@`));
      // { text, buttons }: כרטיס של הבוט עם הכפתורים שלו
      if (sent && typeof sent === "object") shown = sent.text ? { text: String(sent.text), ...(sent.buttons ? { buttons: sent.buttons } : {}) } : null;
      else shown = sent ? { text: String(sent) } : fromBot ? null : { text: VIEW_ONCE_TEXT };
    }
    // הודעה מהבוט (כרטיס או טקסט): בלי כוכביות של הדגשה
    const botJid = `${String(getBotPhone() || "")}@`;
    if (shown && !key.fromMe && (shown.buttons || (botJid.length > 1 && [id, key.remoteJid, key.remoteJidAlt, key.senderPn].some((j) => String(j || "").startsWith(botJid))))) {
      shown = { ...shown, text: plainWaText(shown.text) };
    }
    if (!shown) return;
    if (d.chats[id]?.messages.some((x) => x.id === key.id)) return;
    // הודעות פרטיות רק בזמן חיפוש (ההגדרה של הנהג). מה שנשלח מהאפליקציה נשמר תמיד
    if (!force && !accepting(phone) && !recentlyActive(d, id)) return noteSkip(phone, "אין חיפוש פעיל (הודעות פרטיות רק בזמן חיפוש)");

    const at = seconds(m.messageTimestamp) * 1000 || now();
    const full = Object.keys(d.chats).length >= MAX_CHATS;
    if (!d.chats[id] && full && at < Math.min(...Object.values(d.chats).map((c) => c.at))) return;

    const chat = chatOf(d, id);
    const me = Boolean(key.fromMe);
    const entry = { id: key.id, me, at, text: String(shown.text).slice(0, MAX_TEXT) };
    if (shown.quote) entry.quote = shown.quote;
    if (shown.buttons && !me) entry.buttons = shown.buttons;
    if (shown.location) entry.location = shown.location;
    const media = describeMedia(m.message);
    if (media) entry.media = media.show;
    if (media?.src) {
      entry.src ={ ...media.src, key: { remoteJid: key.remoteJid, id: key.id, fromMe: me, ...(key.participant ? { participant: key.participant } : {}) } };
    }
    if (!me) {
      entry.jid = key.remoteJid; // לסימון נקרא
      const own = /^(\d+)@s\.whatsapp\.net$/.exec(id)?.[1]?.replace(/^972/, "0");
      const phones = (shown.phones || findPhones(shown.text)).filter((p) => p !== own);
      if (phones.length) entry.phones = phones;
      const name = m.verifiedBizName || m.pushName;
      if (name) chat.name = String(name).slice(0, 80);
    }
    chat.messages.push(entry);
    chat.messages.sort((a, b) => a.at - b.at);
    chat.messages.splice(0, chat.messages.length - MAX_MESSAGES);
    dropOldThumbs(chat);
    chat.at = Math.max(chat.messages.at(-1)?.at || 0, at);
    if (me && live) chat.unread = 0;
    else if (!me) chat.unread += 1;
    // סימן בלבד, בלי תוכן: הטלפון מושך את ההודעה בערוץ המוצפן
    if (!me && live) d.inSeq = Math.max(now(), (d.inSeq || 0) + 1);
    trim(d);
    changed(phone);
    if (!me && live) onIncoming(phone);
  }

  function watchStatus(sock, phone) {
    if (watched.has(sock) || !sock.ev?.on) return;
    watched.add(sock);
    sock.ev.on("messages.update", (updates) => {
      try {
        if (accountOf(sock) !== phone || !enabled(phone)) return;
        const d = data(phone);
        let any = false;
        for (const { key, update } of updates || []) {
          const status = Number(update?.status);
          const jid = privateJid(key?.remoteJid);
          if (!key?.fromMe || !jid || !(status > 0)) continue;
          const message = d.chats[d.aliases[jid] || jid]?.messages.find((x) => x.id === key.id);
          if (!message || (message.status || 0) >= status) continue;
          message.status = status;
          any = true;
        }
        if (any) changed(phone);
      } catch (err) {
        onError(new Error(`chat status failed: ${err.name}`));
      }
    });
  }

  function confirm(phone, m) {
    const body = unwrap(m.message);
    const found = CONFIRM_RE.exec(String(body?.conversation || body?.extendedTextMessage?.text || "").trim());
    if (!found) return false;
    if (now() - seconds(m.messageTimestamp) * 1000 > PAIR_TTL) return true;
    for (const [id, pairing] of pairings) {
      if (pairing.phone !== phone || pairing.code !== found[1] || now() > pairing.expiresAt || !isActiveDevice(id, phone)) continue;
      keys.set(id, { phone, key: pairing.key.toString("base64") });
      saveKeys();
      pairings.delete(id);
    }
    return true;
  }

  // נקרא על כל הודעה בסשן של נהג. תקלה כאן לעולם לא עוצרת את סריקת הנסיעות
  // אבחון: למה הודעות פרטיות לא נכנסות לאפליקציה (שורה אחת ללוג, לכל היותר פעם ב-10 דקות לנהג)
  const skipNotes = new Map();
  function noteSkip(phone, why) {
    const k = `${phone}|${why}`;
    if (now() - (skipNotes.get(k) || 0) < 10 * 60 * 1000) return;
    skipNotes.set(k, now());
    console.log(`💬 [צ'אטים באפליקציה ${phone}] הודעה פרטית לא נשמרה: ${why}`);
  }

  function ingest(sock, upsert, phone) {
    try {
      if (!phone) return;
      if (accountOf(sock) !== phone) {
        if ((upsert?.messages || []).some((m) => privateJid(m?.key?.remoteJid))) noteSkip(phone, `החשבון המחובר (${String(sock?.user?.id || "").slice(-24)}) לא תואם לנהג`);
        return;
      }
      // "notify" הוא הודעה שהגיעה מוואטסאפ. מה שהשרת שולח בשם הנהג מגיע כ-"append" ולא יכול לאשר
      const live = upsert?.type === "notify";
      const messages = (upsert?.messages || []).filter((m) => privateJid(m?.key?.remoteJid) && (m.message || m.key.isViewOnce));
      if (!messages.length) return;
      const rest = messages.filter((m) => !(live && m.key.fromMe && confirm(phone, m)));
      if (!enabled(phone)) {
        noteSkip(phone, "אין מכשיר אפליקציה מאושר לצ'אטים");
        return;
      }
      watchStatus(sock, phone);
      for (const m of rest) record(phone, sock, m, live);
    } catch (err) {
      onError(new Error(`chat ingest failed: ${err.name}`));
    }
  }

  function start(device, body) {
    if (!ownSock(device.phone)) throw new AppError(409, "הוואטסאפ שלך לא מחובר לבוט, או שמקושר אליו מספר אחר");
    let pairing;
    try {
      pairing = agree(body.key);
    } catch {
      throw new AppError(400, "המפתח לא תקין");
    }
    for (const [id, p] of pairings) if (now() > p.expiresAt) pairings.delete(id);
    forget(device.id);
    pairings.set(device.id, { phone: device.phone, key: pairing.key, code: pairing.code, expiresAt: now() + PAIR_TTL });
    onPairing(device.phone, pairing.code);
    return { server: pairing.serverPublic, botPhone: getBotPhone() };
  }

  function summary(phone) {
    const d = data(phone);
    return Object.values(d.chats)
      .filter((chat) => !isHiddenChat(d, chat.id))
      .sort((a, b) => b.at - a.at)
      .slice(0, MAX_CHATS)
      .map((chat) => {
        const last = chat.messages.at(-1);
        const withPhone = chat.messages.findLast((m) => !m.me && m.phones?.length);
        const tg = isTelegramChat(chat.id);
        return {
          id: chat.id,
          // הסימן בשם: גם באפליקציה ישנה רואים מיד שזה טלגרם ולא סדרן בוואטסאפ
          name: tg ? `✈️ טלגרם · ${chat.name || chat.id.slice(TG_PREFIX.length)}` : chat.name,
          // bot: שם המשתמש של בוט (לקישור t.me). tgUser: אדם (סדרן ששלח נסיעה בקבוצת טלגרם), לפי המזהה
          ...(tg && (/^u\d+$/.test(chat.id.slice(TG_PREFIX.length))
            ? { telegram: true, tgUser: chat.id.slice(TG_PREFIX.length + 1) }
            : { telegram: true, bot: chat.id.slice(TG_PREFIX.length) })),
          phone: /^(\d+)@s\.whatsapp\.net$/.exec(chat.id)?.[1] || null,
          at: chat.at,
          unread: chat.unread,
          last: last ? { text: last.text.slice(0, 120), me: last.me, status: last.status || 0 } : null,
          customer: withPhone ? { phone: withPhone.phones.at(-1), at: withPhone.at } : null,
        };
      });
  }

  // הסדרן אישר בבוט הטלגרם (קישור וואטסאפ אליו): הצ'אט איתו נפתח כבר עכשיו, ריק, כדי שהכפתור "לצ'אט עם הסדרן"
  // באפליקציה יפתח אותו כאן (ולא את וואטסאפ), ושההודעה שלו תיכנס גם בלי חיפוש פעיל
  function dispatcherChat(d, wa, botName = "") {
    const jid = privateJid(`${wa}@s.whatsapp.net`);
    if (!jid) return;
    const id = d.aliases[jid] || jid;
    const fresh = !Object.hasOwn(d.chats, id);
    const chat = chatOf(d, id);
    chat.opened = now();
    if (fresh) chat.at = now();
    if (!chat.name) chat.name = `הסדרן${botName ? ` (${String(botName).slice(0, 40)})` : ""}`;
    trim(d);
  }

  // הודעה בצ'אט עם בוט של תחנה בטלגרם (מ-telegram-manager.js). נשמרת רק בצ'אט שנפתח מבקשת נסיעה
  // באפליקציה ("start"), ורק בזמן שהנהג פעיל בו. שום דבר לא נשלח מכאן לבוט
  function telegramEvent(phone, event) {
    try {
      const id = telegramChatId(event?.bot);
      if (!phone || !id || !enabled(phone)) return false;
      const d = data(phone);
      const kind = event.kind;
      // פתיחה בלי הודעה משלנו (לחיצה על כפתור בקבוצה): מזהה מקומי לפי הזמן
      const msgId = kind === "start" && !event.id ? `ts${Math.trunc(Number(event.at) || now())}` : `t${Math.trunc(Number(event.id) || 0)}`;
      if (msgId === "t0") return false;
      const text = String(event.text ?? "").slice(0, MAX_TEXT);
      let buttons = cleanTelegramButtons(event.buttons);
      // קישור וואטסאפ לסדרן בהודעה של הבוט = הסדרן אישר ויפנה בוואטסאפ
      let wa = /^\d{9,15}$/.test(String(event.wa || "")) ? String(event.wa) : undefined;
      // 05x -> 9725x, כמו המזהה של הצ'אט בוואטסאפ (כך האפליקציה מוצאת את הצ'אט עם הסדרן)
      if (wa && /^0\d{8,9}$/.test(wa)) wa = `972${wa.slice(1)}`;
      // הכפתור של הבוט עם הקישור לוואטסאפ של הסדרן פותח את וואטסאפ. במקומו הכפתור הירוק "לצ'אט עם הסדרן",
      // שפותח את הצ'אט איתו כאן באפליקציה
      if (wa && buttons) {
        const toDispatcher = (b) => b.k === "u" && waLinkPhone(b.u) === wa;
        buttons = buttons.map((row) => row.filter((b) => !toDispatcher(b))).filter((row) => row.length);
        if (!buttons.length) buttons = undefined;
      }
      const at = Number(event.at) || now();

      if (kind === "start") {
        const chat = chatOf(d, id);
        if (event.name) chat.name = String(event.name).slice(0, 60);
        chat.at = now();
        chat.opened = now();
        if (!chat.messages.some((x) => x.id === msgId)) {
          chat.messages.push({ id: msgId, me: true, at, text: !text || /^\/start\b/.test(text) ? "🚕 ביקשת את הנסיעה" : text, status: 1 });
          chat.messages.splice(0, chat.messages.length - MAX_MESSAGES);
        }
        trim(d);
        changed(phone);
        return true;
      }

      // אדם בטלגרם (tg:u<מזהה>): כמו וואטסאפ, לפי אותה הגדרה (חיפוש פעיל או "תמיד"). בוט: רק כשהצ'אט פעיל
      if (isHiddenChat(d, id)) return false;
      const person = isTelegramPerson(id);
      if (!(Object.hasOwn(d.chats, id) && recentlyActive(d, id)) && !(person && accepting(phone))) return false;
      const chat = chatOf(d, id);
      if (event.name && !chat.name) chat.name = String(event.name).slice(0, 60);
      const me = Boolean(event.me);
      const existing = chat.messages.find((x) => x.id === msgId);

      if (existing && kind !== "edit") return false; // אותה הודעה שוב (push וסריקה)
      if (kind === "edit") {
        if (!existing) return false;
        const textChanged = Boolean(text) && existing.text !== text;
        const before = JSON.stringify(existing.buttons || null);
        if (text) existing.text = text;
        if (buttons) existing.buttons = buttons;
        else delete existing.buttons;
        if (wa && !me) {
          existing.wa = wa;
          dispatcherChat(d, wa, chat.name);
        }
        if (!textChanged && before === JSON.stringify(existing.buttons || null)) return false;
        if (!me) existing.phones = findPhones(existing.text);
        // הבוט עדכן את ההודעה (למשל "הנסיעה עברה לנהג אחר"): כמו הודעה חדשה
        if (textChanged && !me) {
          chat.at = now();
          chat.unread = Math.max(1, chat.unread);
          d.inSeq = Math.max(now(), (d.inSeq || 0) + 1);
        }
        changed(phone);
        if (textChanged && !me) onIncoming(phone);
        return true;
      }

      if (!text && !buttons) return false;
      if (wa && !me) dispatcherChat(d, wa, chat.name);
      const entry = { id: msgId, me, at, text: text || "📎" };
      if (me) entry.status = 1;
      if (buttons) entry.buttons = buttons;
      if (wa && !me) entry.wa = wa;
      // מיקום שהבוט שלח (איסוף / יעד): כפתור ניווט בבועה
      const lat = Number(event.location?.lat), lng = Number(event.location?.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng)) entry.location = { lat, lng };
      if (!me) {
        const phones = findPhones(entry.text);
        if (phones.length) entry.phones = phones;
      }
      chat.messages.push(entry);
      chat.messages.sort((a, b) => a.at - b.at);
      chat.messages.splice(0, chat.messages.length - MAX_MESSAGES);
      chat.at = Math.max(chat.at, at);
      if (me) chat.unread = 0;
      else {
        chat.unread += 1;
        d.inSeq = Math.max(now(), (d.inSeq || 0) + 1);
      }
      trim(d);
      changed(phone);
      if (!me) onIncoming(phone);
      return true;
    } catch (err) {
      onError(new Error(`telegram chat failed: ${err.name}`));
      return false;
    }
  }

  // האם לקלוט עכשיו הודעות מהבוט הזה (גם לסריקה התקופתית בטלגרם)
  function telegramActive(phone, bot) {
    const id = telegramChatId(bot);
    if (!phone || !id || !keysFor(phone)) return false;
    const d = data(phone);
    if (isTelegramPerson(id) && accepting(phone)) return true;
    return Object.hasOwn(d.chats, id) && recentlyActive(d, id);
  }
  const keysFor = (phone) => [...keys.values()].some((r) => r.phone === phone);

  function telegramGuard(device) {
    if (!telegram) throw new AppError(501, "טלגרם לא זמין בשרת");
    const recent = (sendTimes.get(device.phone) || []).filter((t) => now() - t < 60000);
    if (recent.length >= SENDS_PER_MINUTE) throw new AppError(429, "יותר מדי הודעות בדקה. נסה עוד רגע.");
    sendTimes.set(device.phone, [...recent, now()]);
  }

  async function sendTelegram(device, id, text) {
    telegramGuard(device);
    const bot = id.slice(TG_PREFIX.length);
    // בטלגרם זמן הגעה נשלח כמספר בלבד (בוטים של תחנות מבינים רק מספר): "15 דקות" יוצא "15", גם מאפליקציה ישנה
    text = String(text).replace(/^\s*(\d{1,3})\s*(?:דקות|דק['׳]?|ד['׳])\s*$/, "$1");
    let sent;
    try {
      sent = await telegram.send(device.phone, bot, text);
    } catch {
      sent = null;
    }
    if (!sent?.ok) throw new AppError(502, sent?.reason || "ההודעה לא נשלחה בטלגרם. נסה שוב.");
    if (sent.id) telegramEvent(device.phone, { kind: "message", bot, id: sent.id, me: true, at: sent.at || now(), text });
    return { sent: true };
  }

  function cacheMedia(cacheKey, buffer) {
    mediaCache.delete(cacheKey);
    mediaCache.set(cacheKey, { buffer, at: now() });
    let total = 0;
    for (const entry of mediaCache.values()) total += entry.buffer.length;
    for (const [k, entry] of mediaCache) {
      if (total <= MEDIA_CACHE_BYTES && now() - entry.at < MEDIA_CACHE_MS) continue;
      if (k === cacheKey) continue;
      mediaCache.delete(k);
      total -= entry.buffer.length;
    }
  }

  async function mediaBuffer(phone, message) {
    const cacheKey = `${phone}|${message.id}`;
    const cached = mediaCache.get(cacheKey);
    if (cached && now() - cached.at < MEDIA_CACHE_MS) {
      cacheMedia(cacheKey, cached.buffer);
      return cached.buffer;
    }
    if (!mediaLoads.has(cacheKey)) {
      const load = (async () => {
        const sock = ownSock(phone);
        if (!sock) throw new AppError(409, "הוואטסאפ שלך לא מחובר כרגע");
        let buffer;
        try {
          const { key, ...src } = message.src;
          let stop;
          const limit = new Promise((_, reject) => { stop = setTimeout(() => reject(new Error("timeout")), MEDIA_TIMEOUT_MS); });
          try {
            buffer = await Promise.race([downloadMedia(sock, key, src), limit]);
          } finally {
            clearTimeout(stop);
          }
        } catch (err) {
          onError(new Error(`chat media download failed: ${err?.name || "Error"} ${String(err?.message || "").slice(0, 60)}`));
          throw new AppError(502, "לא הצלחנו להוריד את הקובץ מוואטסאפ. נסה שוב או פתח בוואטסאפ.");
        }
        if (!buffer?.length) throw new AppError(502, "הקובץ ריק");
        if (buffer.length > MAX_MEDIA_BYTES) throw new AppError(413, "הקובץ גדול מדי. פתח אותו בוואטסאפ.");
        buffer = Buffer.from(buffer);
        cacheMedia(cacheKey, buffer);
        return buffer;
      })();
      mediaLoads.set(cacheKey, load);
      load.finally(() => mediaLoads.delete(cacheKey)).catch(() => {});
    }
    return mediaLoads.get(cacheKey);
  }

  const operations = {
    async sync({ device, args, res }) {
      const { phone } = device;
      if (Number(args.rev) === data(phone).rev && args.wait) {
        waiters.get(device.id)?.finish();
        await new Promise((resolve) => {
          const waiter = { phone };
          waiter.finish = () => {
            clearTimeout(timeout);
            res?.off?.("close", waiter.finish);
            if (waiters.get(device.id) === waiter) waiters.delete(device.id);
            resolve();
          };
          const timeout = setTimeout(waiter.finish, Math.min(MAX_WAIT_SEC, Number(args.wait) || 0) * 1000);
          res?.on?.("close", waiter.finish);
          waiters.set(device.id, waiter);
        });
      }
      if (!keys.has(device.id)) throw new AppError(410, "החיבור לצ'אטים בוטל");
      resolveLids(phone);
      const d = data(phone);
      let id = String(args.chat || "");
      id = d.aliases[id] || id;
      const chat = Object.hasOwn(d.chats, id) ? d.chats[id] : null;
      return {
        rev: d.rev,
        connected: Boolean(ownSock(phone)),
        chats: summary(phone),
        hidden: hiddenList(d),
        chat: chat && { id: chat.id, messages: forPhone(chat.messages.slice(-PAGE_MESSAGES)), more: chat.messages.length > PAGE_MESSAGES },
      };
    },

    // הודעות ישנות יותר בצ'אט: עד 80 לפני ההודעה before (מזהה)
    async older({ device, args }) {
      const d = data(device.phone);
      let id = String(args.chat || "");
      id = d.aliases[id] || id;
      const chat = Object.hasOwn(d.chats, id) ? d.chats[id] : null;
      if (!chat) throw new AppError(404, "הצ'אט לא נמצא");
      const index = chat.messages.findIndex((m) => m.id === String(args.before || ""));
      const end = index < 0 ? Math.max(0, chat.messages.length - PAGE_MESSAGES) : index;
      const start = Math.max(0, end - PAGE_MESSAGES);
      return { messages: forPhone(chat.messages.slice(start, end)), more: start > 0 };
    },

    // פתיחת צ'אט עם הסדרן של נסיעה של הנהג עצמו
    async open({ device, args }) {
      const ride = getRide(device.phone, String(args.rideId || ""));
      if (!ride) throw new AppError(404, "הנסיעה לא נמצאה");
      const jid = privateJid(ride.contact ? `${ride.contact}@s.whatsapp.net` : ride.chatJid);
      if (!jid) throw new AppError(409, "אין בנסיעה הזו מספר של סדרן");
      const d = data(device.phone);
      const lid = privateJid(ride.chatJid);
      if (lid?.endsWith("@lid") && jid.endsWith("@s.whatsapp.net") && ride.contactIsSender) link(d, lid, jid);
      const id = d.aliases[jid] || jid;
      const chat = chatOf(d, id);
      chat.at = now();
      chat.opened = now();
      if (!chat.name && ride.dispatcher) chat.name = ride.dispatcher;
      trim(d);
      changed(device.phone);
      return { chat: id };
    },

    // פתיחת צ'אט עם מספר מקישור וואטסאפ שהנהג לחץ עליו. רק נפתח: שום הודעה לא נשלחת
    async openPhone({ device, args }) {
      const phone = String(args.phone || "");
      if (!/^[1-9]\d{8,14}$/.test(phone)) throw new AppError(400, "המספר בקישור לא תקין");
      const d = data(device.phone);
      const jid = `${phone}@s.whatsapp.net`;
      const id = d.aliases[jid] || jid;
      const chat = chatOf(d, id);
      chat.at = now();
      chat.opened = now();
      trim(d);
      changed(device.phone);
      return { chat: id };
    },

    // פתיחת צ'אט עם מי שביקש נסיעה שהנהג עצמו הפיץ
    async openPerson({ device, args }) {
      const contact = getPublishContact(device.phone, String(args.jobId || ""), Number(args.n));
      const jid = contact && privateJid(contact.jid);
      if (!jid) throw new AppError(404, "אין מספר של המבקש");
      const d = data(device.phone);
      const id = d.aliases[jid] || jid;
      const chat = chatOf(d, id);
      chat.at = now();
      chat.opened = now();
      if (!chat.name && contact.name) chat.name = String(contact.name).slice(0, 60);
      trim(d);
      changed(device.phone);
      return { chat: id };
    },

    // תמונה, סרטון או מדבקה מצ'אט של הנהג, בחלקים של ~1MB. התוכן לא נשמר בדיסק
    async media({ device, args }) {
      const d = data(device.phone);
      let id = String(args.chat || "");
      id = d.aliases[id] || id;
      const chat = Object.hasOwn(d.chats, id) ? d.chats[id] : null;
      const message = chat?.messages.find((x) => x.id === String(args.id || ""));
      if (!message?.src || !message.media) throw new AppError(404, "הקובץ לא נמצא");
      if ((message.media.size || 0) > MAX_MEDIA_BYTES) throw new AppError(413, "הקובץ גדול מדי. פתח אותו בוואטסאפ.");
      const buffer = await mediaBuffer(device.phone, message);
      const parts = Math.max(1, Math.ceil(buffer.length / MEDIA_PART));
      const part = Math.trunc(Number(args.part) || 0);
      if (part < 0 || part >= parts) throw new AppError(400, "חלק לא תקין");
      return {
        mime: message.media.mime,
        size: buffer.length,
        parts,
        part,
        data: buffer.subarray(part * MEDIA_PART, (part + 1) * MEDIA_PART).toString("base64"),
      };
    },

    async send({ device, args }) {
      const text = String(args.text ?? "").trim();
      if (!text || text.length > MAX_TEXT) throw new AppError(400, "ההודעה ריקה או ארוכה מדי");
      const d = data(device.phone);
      let id = String(args.chat || "");
      id = d.aliases[id] || id;
      // צ'אט עם בוט של תחנה בטלגרם: נשלח מהטלגרם של הנהג
      if (isTelegramChat(id) && Object.hasOwn(d.chats, id)) return sendTelegram(device, id, text);
      if (!privateJid(id) || !Object.hasOwn(d.chats, id)) throw new AppError(404, "הצ'אט לא נמצא");
      const sock = ownSock(device.phone);
      if (!sock) throw new AppError(409, "הוואטסאפ שלך לא מחובר כרגע");

      const recent = (sendTimes.get(device.phone) || []).filter((t) => now() - t < 60000);
      if (recent.length >= SENDS_PER_MINUTE) throw new AppError(429, "יותר מדי הודעות בדקה. נסה עוד רגע.");
      sendTimes.set(device.phone, [...recent, now()]);

      let quoted;
      if (args.rideId) {
        const ride = getRide(device.phone, String(args.rideId));
        const target = ride && privateJid(ride.contact ? `${ride.contact}@s.whatsapp.net` : ride.chatJid);
        if (target && (d.aliases[target] || target) === id) quoted = quoteForRide(device.phone, ride) || undefined;
      }
      let sent;
      try {
        // linkPreview: null כדי שהשרת לא יפתח קישורים שנכתבו בצ'אט
        sent = await sock.sendMessage(id, { text, linkPreview: null }, { privateChat: true, ...(quoted && { quoted }) });
      } catch {
        throw new AppError(502, "ההודעה לא נשלחה. בדוק בוואטסאפ ונסה שוב.");
      }
      if (sent?.key?.id && keys.has(device.id)) {
        record(device.phone, sock, {
          key: { ...sent.key, remoteJid: id, fromMe: true },
          message: sent.message || { conversation: text },
          messageTimestamp: Math.floor(now() / 1000),
        }, true, { force: true });
      }
      return { sent: true };
    },

    // תמונה, סרטון או קובץ מהטלפון לצ'אט קיים, בחלקים של ~1MB, ונשלח מהוואטסאפ של הנהג
    async upload({ device, args }) {
      const d = data(device.phone);
      let id = String(args.chat || "");
      id = d.aliases[id] || id;
      if (!privateJid(id) || !Object.hasOwn(d.chats, id)) throw new AppError(404, "הצ'אט לא נמצא");
      const uploadId = String(args.upload || "");
      if (!/^[\w-]{8,40}$/.test(uploadId)) throw new AppError(400, "הקובץ לא תקין");
      const part = Math.trunc(Number(args.part));
      const parts = Math.trunc(Number(args.parts));
      if (!(parts >= 1 && parts <= MAX_UPLOAD_PARTS) || !(part >= 0 && part < parts)) throw new AppError(413, "הקובץ גדול מדי (עד 16MB)");
      for (const [k, u] of uploads) if (now() - u.at > UPLOAD_TTL_MS) uploads.delete(k);
      const slot = `${device.id}|${uploadId}`;
      if (part === 0) {
        for (const k of [...uploads.keys()]) if (k.startsWith(`${device.id}|`)) uploads.delete(k); // קובץ אחד בכל פעם
        uploads.set(slot, { chat: id, parts, chunks: [], size: 0, at: now() });
      }
      const pending = uploads.get(slot);
      if (!pending || pending.chat !== id || pending.parts !== parts || pending.chunks.length !== part) {
        uploads.delete(slot);
        throw new AppError(409, "השליחה נקטעה. נסה שוב.");
      }
      const chunk = Buffer.from(String(args.data || ""), "base64");
      pending.size += chunk.length;
      if (!chunk.length || pending.size > MAX_UPLOAD_BYTES) {
        uploads.delete(slot);
        throw new AppError(413, "הקובץ גדול מדי (עד 16MB)");
      }
      pending.chunks.push(chunk);
      pending.at = now();
      if (part < parts - 1) return { received: part };
      uploads.delete(slot);

      const sock = ownSock(device.phone);
      if (!sock) throw new AppError(409, "הוואטסאפ שלך לא מחובר כרגע");
      const recent = (sendTimes.get(device.phone) || []).filter((t) => now() - t < 60000);
      if (recent.length >= SENDS_PER_MINUTE) throw new AppError(429, "יותר מדי הודעות בדקה. נסה עוד רגע.");
      sendTimes.set(device.phone, [...recent, now()]);

      const buffer = Buffer.concat(pending.chunks);
      const content = uploadContent(buffer, args);
      let sent;
      try {
        sent = await sock.sendMessage(id, content, { privateChat: true });
      } catch (err) {
        onError(new Error(`chat upload send failed: ${err?.name || "Error"} ${String(err?.message || "").slice(0, 60)}`));
        throw new AppError(502, "הקובץ לא נשלח. בדוק בוואטסאפ ונסה שוב.");
      }
      if (sent?.key?.id && keys.has(device.id)) {
        record(device.phone, sock, {
          key: { ...sent.key, remoteJid: id, fromMe: true },
          message: sent.message || { conversation: content.caption || "📎 קובץ" },
          messageTimestamp: Math.floor(now() / 1000),
        }, true, { force: true });
        // מה שהנהג שלח מוצג מיד, בלי להוריד בחזרה מוואטסאפ
        if (content.image || content.video || content.audio) cacheMedia(`${device.phone}|${sent.key.id}`, content.audio || buffer);
      }
      return { sent: true };
    },

    // תגובת אימוג'י מהאפליקציה על הודעה בצ'אט. emoji ריק = הסרת התגובה של הנהג
    async react({ device, args }) {
      const emoji = cleanEmoji(args.emoji);
      if (emoji === null) throw new AppError(400, "התגובה לא תקינה");
      const d = data(device.phone);
      let id = String(args.chat || "");
      id = d.aliases[id] || id;
      if (!privateJid(id) || !Object.hasOwn(d.chats, id)) throw new AppError(404, "הצ'אט לא נמצא");
      const message = d.chats[id].messages.find((x) => x.id === String(args.id || ""));
      if (!message || message.text === "ההודעה נמחקה") throw new AppError(404, "ההודעה לא נמצאה");
      const sock = ownSock(device.phone);
      if (!sock) throw new AppError(409, "הוואטסאפ שלך לא מחובר כרגע");

      const recent = (sendTimes.get(device.phone) || []).filter((t) => now() - t < 60000);
      if (recent.length >= SENDS_PER_MINUTE) throw new AppError(429, "יותר מדי הודעות בדקה. נסה עוד רגע.");
      sendTimes.set(device.phone, [...recent, now()]);

      const target = { remoteJid: message.jid || id, id: message.id, fromMe: Boolean(message.me) };
      try {
        await sock.sendMessage(id, { react: { text: emoji, key: target } }, { privateChat: true });
      } catch {
        throw new AppError(502, "התגובה לא נשלחה. נסה שוב.");
      }
      setReaction(message, "me", emoji);
      changed(device.phone);
      return { sent: true };
    },

    // הסתרה קבועה של צ'אט (בוואטסאפ או בטלגרם) מהאפליקציה, או החזרה שלו. בוואטסאפ / טלגרם עצמם לא משתנה כלום
    async hideChat({ device, args }) {
      const d = data(device.phone);
      let id = String(args.chat || "");
      id = d.aliases[id] || id;
      if (!/^(tg:[\w]{2,64}|\d{6,20}@(s\.whatsapp\.net|lid))$/.test(id)) throw new AppError(400, "צ'אט לא תקין");
      const hidden = hiddenOf(d);
      if (args.on === false) delete hidden[id];
      else {
        const chat = Object.hasOwn(d.chats, id) ? d.chats[id] : null;
        const name = String(args.name || chat?.name || "").slice(0, 60);
        hidden[id] = { name, at: now() };
        // מה שכבר הגיע ממנו נמחק מהאפליקציה, כולל "לא נקרא"
        if (chat) delete d.chats[id];
        const list = Object.entries(hidden).sort((a, b) => a[1].at - b[1].at);
        while (list.length > 100) delete hidden[list.shift()[0]];
      }
      changed(device.phone);
      return { hidden: hiddenList(d) };
    },

    // לחיצה של הנהג על כפתור של בוט הטלגרם (כמו לחיצה בטלגרם עצמו)
    async tgPress({ device, args }) {
      const d = data(device.phone);
      const id = String(args.chat || "");
      if (!isTelegramChat(id)) return waPress(device, d, id, args);
      if (!isTelegramChat(id) || !Object.hasOwn(d.chats, id)) throw new AppError(404, "הצ'אט לא נמצא");
      const message = d.chats[id].messages.find((x) => x.id === String(args.id || ""));
      const r = Math.trunc(Number(args.r)), c = Math.trunc(Number(args.c));
      const button = message?.buttons?.flat().find((b) => b.r === r && b.c === c);
      if (!button) throw new AppError(404, "הכפתור כבר לא קיים");
      telegramGuard(device);
      const bot = id.slice(TG_PREFIX.length);
      let result;
      try {
        result = await telegram.press(device.phone, bot, Number(message.id.slice(1)), r, c);
      } catch {
        result = null;
      }
      if (!result?.ok) throw new AppError(502, result?.reason || "הלחיצה לא נשלחה בטלגרם. נסה שוב.");
      if (result.id) telegramEvent(device.phone, { kind: "message", bot, id: result.id, me: true, at: result.at || now(), text: result.text || button.t });
      const url = /^(https:\/\/|tg:\/\/)\S{3,4000}$/i.test(String(result.url || "")) ? String(result.url) : undefined;
      const special = url || result.copy || result.telegram;
      // answer: לאפליקציה ישנה שלא יודעת לפתוח קישור מכפתור
      return { sent: !special, answer: special && !result.answer ? "את הכפתור הזה פותחים בטלגרם (עדכן את האפליקציה)" : String(result.answer || "").slice(0, 200), ...(url ? { url } : {}), ...(result.copy ? { copy: String(result.copy).slice(0, 500) } : {}), ...(result.telegram ? { telegram: true } : {}) };
    },

    async read({ device, args }) {
      const d = data(device.phone);
      let id = String(args.chat || "");
      id = d.aliases[id] || id;
      const chat = Object.hasOwn(d.chats, id) ? d.chats[id] : null;
      if (!chat?.unread) return {};
      const unread = chat.messages.filter((m) => !m.me).slice(-chat.unread);
      chat.unread = 0;
      changed(device.phone);
      if (isTelegramChat(id)) {
        await Promise.resolve(telegram?.read?.(device.phone, id.slice(TG_PREFIX.length))).catch(() => {});
        return {};
      }
      const sock = ownSock(device.phone);
      if (sock?.readMessages && unread.length) {
        await sock.readMessages(unread.map((m) => ({ remoteJid: m.jid || id, id: m.id, fromMe: false }))).catch(() => {});
      }
      return {};
    },

    async off({ device }) {
      forget(device.id);
      return {};
    },
  };

  async function handle(device, body, res) {
    const saved = keys.get(device.id);
    if (!saved || saved.phone !== device.phone) {
      const pairing = pairings.get(device.id);
      if (pairing && now() <= pairing.expiresAt) throw new AppError(425, "מחכה לאישור מהוואטסאפ שלך");
      throw new AppError(410, "צריך לחבר מחדש את הצ'אטים");
    }
    const key = Buffer.from(saved.key, "base64");
    let request;
    try {
      request = open(key, body.box, "req");
    } catch {
      throw new AppError(400, "הבקשה לא תקינה");
    }
    const rid = String(request?.rid || "");
    if (!/^[\w-]{16,64}$/.test(rid)) throw new AppError(400, "הבקשה לא תקינה");
    if (!(Math.abs(now() - Number(request.ts)) < CLOCK_SKEW)) throw new AppError(400, "השעון בטלפון לא מכוון");
    for (const [nonce, until] of seenNonces) {
      if (until > now()) break; // לפי סדר ההכנסה
      seenNonces.delete(nonce);
    }
    const nonce = `${device.id}:${rid}`;
    if (seenNonces.has(nonce)) throw new AppError(409, "הבקשה כבר טופלה");
    seenNonces.set(nonce, now() + 2 * CLOCK_SKEW);

    let result;
    try {
      const op = String(request.op);
      const all = Object.hasOwn(operations, op) ? operations : Object.hasOwn(extraOps, op) ? extraOps : null;
      if (!all) throw new AppError(404, "לא נמצא");
      result = { status: 200, body: await all[op]({ device, args: request.args || {}, res }) };
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      result = { status: err.status, body: { error: err.message } };
    }
    return { box: seal(key, result, `res|${crypto.createHash("sha256").update(rid).digest("hex")}`) };
  }

  function shutdown() {
    for (const waiter of [...waiters.values()]) waiter.finish();
    flush();
  }

  // רק למכשיר שאישר צ'אטים. מספר, לא תוכן
  const incomingSeq = (deviceId, phone) => (keys.get(deviceId)?.phone === phone ? data(phone).inSeq || 0 : 0);

  return { ingest, start, handle, forget, isReady: (id) => keys.has(id), incomingSeq, shutdown, telegramEvent, telegramActive };
}

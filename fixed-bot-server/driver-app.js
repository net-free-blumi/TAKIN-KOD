// API לאפליקציית הנהגים (/api/app/*).
// הטלפון נלקח תמיד מהטוקן ולעולם לא מהבקשה, כך שנהג רואה ופועל רק בשם עצמו.
// התראות: long-poll. השרת מחזיק את הבקשה ועונה ברגע שמגיעה נסיעה, בלי צורך ב-Firebase.
import crypto from "node:crypto";
import { createDriverChats, findPhones } from "./driver-app-chats.js";
import { FilterError, cleanClaimText, cleanStation, parseFilters, readFilters, rejectReason, sameStation } from "./driver-app-filters.js";
import { createDriverAppStore } from "./driver-app-store.js";
import { AppError, createDriverAuth, normalizeMobile } from "./driver-app-auth.js";
import { applyFee, createDriverLog, feeFromBody, israelDate, summarize } from "./driver-app-log.js";
import { cleanFee, defaultPct, feeLabel, feeOf } from "./ride-fee.js";
import { rangeText, rideWeekStats, weekDays } from "./weekly-summary.js";
import { SPEEDS } from "./ride-publisher.js";
import { liveOf } from "./near-search.js";
import { ALERT_FIELDS, DEFAULT_ALERT_TEMPLATE, DEFAULT_POST_TEMPLATE, POST_FIELDS, alertValues, buildPostText, buildRideAlertText, cleanTemplate, postValues } from "./ride-alert-text.js";
import { MAX_REPORT_TEXT, buildReport, cleanDeviceInfo, createReportLimiter } from "./driver-app-report.js";

export { summarize };

export const CLAIM_WINDOW_MS = 25 * 60 * 1000;
const NOTIFY_MAX_AGE_MS = 10 * 60 * 1000;
const MAX_WAIT_SEC = 55;
const MAX_SEARCHES = 6;
const OUTCOMES = new Set(["got", "done", "missed"]);
const GROUP_MESSAGES = 20;
const MAX_GROUPS_LOGGED = 400;
// השדות שתלויים במקור (קבוצה, סדרן, דרך התפיסה). בנסיעה מאוחדת יש מהם שני סטים: על הנסיעה וב-ride.also
const SOURCE_FIELDS = ["source", "text", "group", "groupJid", "dispatcher", "contact", "chatJid", "contactIsSender", "claimLink", "claimPage", "claimVia", "requestOnly", "groupOnly", "alertId"];
const pickSource = (ride) => Object.fromEntries(SOURCE_FIELDS.map((key) => [key, ride[key] ?? null]));
const hasAlert = (ride, alertId) => ride.alertId === alertId || ride.also?.alertId === alertId;
const APPROVAL_WINDOW_MS = 45 * 60 * 1000;
const TELEGRAM_GUIDE_GAP_MS = 60 * 1000;
const APPROVAL_RE = /^(ק|קיבלת|קבלת|קיבלתה|שלך|סגור|סגרנו|אושר|מאושר|אוקי|אוקיי|ok|okay|לך|קח|תיקח|תקח|כן|יאללה|סע|👍)(?=[\s!.,👍🙏]|$)/iu;


// "1.9.2" מול "1.10.0": מספר מספר
export function compareVersions(a, b) {
  const pa = String(a).split(".").map(Number);
  const pb = String(b).split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

const MAX_PREFS_CHARS = 50000;

export function createDriverApp({
  dir,
  isApproved,
  getProfile,
  isBotOnline,
  // האם הבוט הראשי עצמו מחובר. כשלא: קוד הכניסה מגיע לצ'אט של הנהג עם עצמו
  isMainBotOnline = () => true,
  sendCode,
  describeRide,
  claimRide,
  getSearch,
  chatsDir = `${dir}-chats`,
  getSession = () => null,
  getBotPhone = () => "",
  // הטקסט של הודעת כפתורים שהבוט שלח, לפי המזהה שלה (מגיעה לצ'אט באפליקציה בלי תוכן)
  getSentText = () => null,
  listGroups = async () => null,
  listTelegramGroups = async () => null,
  // (phone, text) -> true כשהדיווח נשלח
  sendReport = async () => false,
  // שולח לנהג בוואטסאפ את מדריך הטלגרם עם הקישור האישי לבוט
  sendTelegramGuide = async () => false,
  describeSearch = null,
  telegram = null,
  quoteForRide = () => null,
  // חיבור הוואטסאפ של הנהג מהאפליקציה: { status(phone), start(phone, { fresh }) }. null = לא זמין בשרת
  whatsapp = null,
  // הפצת נסיעה (ride-publisher.js)
  getPublisher = () => null,
  // מנוי (billing.js). null = אין מנויים בשרת
  billing = null,
  // "שילמתי" מהאפליקציה: (phone, claim) -> הודעה למנהל עם אישור / דחייה
  notifyPaid = async () => false,
  // פניות למנהל (support-tickets.js). null = אין פניות בשרת
  support = null,
  // כל בקשה מהאפליקציה: (phone, version) -> למעקב באתר
  onAppRequest = () => {},
  // הגרסה האחרונה של האפליקציה: () -> { version, notes, url } או null
  latestApp = () => null,
  // אפליקציה ישנה בלי הצעת עדכון: (phone, latest) -> הודעה בוואטסאפ, פעם אחת לכל גרסה
  suggestUpdate = async () => false,
  onError = console.error,
  now = Date.now,
  // הסדרן אישר לנהג נסיעה: הודעה גם בבוט בוואטסאפ. (phone, ride) -> Promise
  onApproved = async () => {},
  // קוד קבוע ומגבלות אחרות, רק לחשבון ההדגמה (driver-app-demo.js)
  authOptions = {},
  // (phone, code) בתחילת חיבור הצ'אטים. רק בחשבון ההדגמה, שמאשר לעצמו. אצל נהג רק הודעה מהוואטסאפ שלו מאשרת
  onChatPairing = () => {},
}) {
  const store = createDriverAppStore(dir, { onError });
  const auth = createDriverAuth({ store, canUseApp: isApproved, isBotOnline, sendCode, onError, now, codeInSelfChat: () => !isMainBotOnline(), ...authOptions });
  const waiters = new Map(); // device id -> { phone, finish }
  const groupCache = new Map(); // phone -> { at, list }
  const telegramGroupCache = new Map(); // phone -> { at, list }
  const telegramGuideAt = new Map(); // phone -> ms
  const reports = createReportLimiter(now);
  // 20 ההודעות האחרונות בכל קבוצה, רק בזיכרון ורק לנהג עצמו
  const groupLog = new Map(); // phone -> Map(jid -> { name, messages })
  const hasDevice = (phone) => [...store.devices.values()].some((d) => d.phone === phone);
  // אירועי הפצה להתראה בטלפון: מבקש חדש וסיכום. רק בזיכרון
  const publishFeed = new Map(); // phone -> { seq, items }

  // קבוצת וואטסאפ (...@g.us) או קבוצה / ערוץ בטלגרם (tg:...)
  const isGroupId = (jid) => /^[\d-]{5,40}@g\.us$/.test(String(jid)) || /^tg:\d{3,20}$/.test(String(jid));

  function groupMessage(rawPhone, jid, message) {
    try {
      const phone = normalizeMobile(rawPhone);
      if (!phone || !isGroupId(jid) || !hasDevice(phone)) return;
      const text = String(message.text || "").slice(0, 1500);
      if (!text) return;
      let groups = groupLog.get(phone);
      if (!groups) groupLog.set(phone, (groups = new Map()));
      const entry = groups.get(jid) || { name: "", messages: [] };
      groups.delete(jid); // האחרונה בסוף, כדי לפנות את הישנות
      groups.set(jid, entry);
      if (message.groupName) entry.name = String(message.groupName).slice(0, 100);
      entry.messages.push({ at: message.at || now(), me: Boolean(message.fromMe), name: String(message.sender || "").slice(0, 60), text });
      entry.messages.splice(0, entry.messages.length - GROUP_MESSAGES);
      if (groups.size > MAX_GROUPS_LOGGED) groups.delete(groups.keys().next().value);
    } catch (err) {
      onError(err);
    }
  }

  const telegramOps = {
    async telegramStatus({ device }) {
      if (!telegram) return { available: false };
      return { available: true, ...telegram.status(device.phone) };
    },
    async telegramRequest({ device, args }) {
      if (!telegram) throw new AppError(501, "טלגרם לא זמין בשרת");
      try {
        return await telegram.request(device.phone, String(args.phone || ""));
      } catch (err) {
        throw new AppError(400, err.message);
      }
    },
    async telegramVerify({ device, args }) {
      if (!telegram) throw new AppError(501, "טלגרם לא זמין בשרת");
      try {
        return await telegram.verify(device.phone, String(args.code || ""), String(args.password || ""));
      } catch (err) {
        throw new AppError(400, err.message);
      }
    },
    async telegramDisconnect({ device }) {
      if (!telegram) throw new AppError(501, "טלגרם לא זמין בשרת");
      groupCache.delete(device.phone);
      telegramGroupCache.delete(device.phone);
      return telegram.disconnect(device.phone);
    },
    // הקישור האישי לבוט חתום, ולכן עובר רק בערוץ המוצפן
    async telegramBotLink({ device }) {
      const bot = telegram?.botLink?.(device.phone);
      if (!bot?.enabled || !bot.link) throw new AppError(409, "בוט הטלגרם לא פעיל כרגע");
      return { link: bot.link, linked: Boolean(bot.linked), username: bot.username || "" };
    },
    // הקבוצה של נסיעה: ההודעות האחרונות שהבוט ראה מאז שעלה
    async group({ device, args }) {
      const jid = String(args.jid || "");
      if (!isGroupId(jid)) throw new AppError(400, "קבוצה לא תקינה");
      const entry = groupLog.get(device.phone)?.get(jid);
      return { name: entry?.name || "", messages: entry ? [...entry.messages] : [] };
    },
  };

  const chats = createDriverChats({
    dir: chatsDir,
    isActiveDevice: (id, phone) => store.devices.get(id)?.phone === phone && isApproved(phone),
    getSession,
    getBotPhone,
    onPairing: onChatPairing,
    getSentText,
    getRide: (phone, id) => withContact(store.driver(phone).rides.find((r) => r.id === id)),
    // מבקש של נסיעה שהנהג הפיץ: לפתוח איתו צ'אט באפליקציה
    getPublishContact: (phone, jobId, n) => {
      try {
        return getPublisher()?.contactOf(phone, jobId, n) || null;
      } catch {
        return null;
      }
    },
    quoteForRide,
    onIncoming: (phone) => {
      for (const waiter of [...waiters.values()]) if (waiter.phone === phone) waiter.finish();
    },
    // הודעות פרטיות רק בזמן חיפוש או הפצה, אלא אם הנהג ביקש לקבל תמיד
    acceptPrivate: (phone) => store.driver(phone).chatsAnytime === true || Boolean(getSearch().get(phone)?.active) || publishActive(phone),
    extraOps: telegramOps,
    // צ'אט עם בוט של תחנה בטלגרם: שליחה ולחיצה מהטלגרם של הנהג, רק כשהנהג שולח
    telegram: telegram?.botSend ? { send: telegram.botSend, press: telegram.botPress, read: telegram.botRead } : null,
    onError,
    now,
  });

  // מטלגרם: הודעה מבוט של תחנה / האם לקלוט ממנו עכשיו
  telegram?.attachBotChat?.({
    botChat: (p, event) => {
      const phone = normalizeMobile(p);
      return phone ? chats.telegramEvent(phone, event) : false;
    },
    botChatActive: (p, bot) => {
      const phone = normalizeMobile(p);
      return phone ? chats.telegramActive(phone, bot) : false;
    },
  });

  const log = createDriverLog({ store, publicRide: (ride) => publicRide(ride), now });
  const statsFor = (phone) => {
    const data = store.driver(phone);
    return summarize(data.rides.filter((r) => !r.removed), now(), data.statsSince || "");
  };

  // נקרא מהסריקה לפני בדיקת הכפילות. תקלה לא מסתירה נסיעה
  function filterRide(phone, ride) {
    try {
      const saved = store.driver(phone).filters;
      return saved ? rejectReason(saved, ride, now()) : null;
    } catch (err) {
      onError(err);
      return null;
    }
  }

  function checked(fn) {
    try {
      return fn();
    } catch (err) {
      if (err instanceof FilterError) throw new AppError(400, err.message);
      throw err;
    }
  }

  // מצב הטלגרם בלי שום סוד: מחובר או לא, ואם הבוט מקושר
  function telegramState(phone) {
    if (!telegram) return { available: false, connected: false, bot: { enabled: false, linked: false } };
    const status = telegram.status(phone) || {};
    const bot = telegram.botLink?.(phone) || {};
    return {
      available: true,
      connected: Boolean(status.connected),
      saved: Boolean(status.hasSavedSession),
      bot: { enabled: Boolean(bot.enabled), linked: Boolean(bot.linked), username: bot.username || "" },
    };
  }

  async function telegramGroups({ device }) {
    if (!telegram || !telegram.status(device.phone)?.connected) {
      throw new AppError(409, "הטלגרם לא מחובר. חבר אותו בהגדרות > טלגרם.");
    }
    let cached = telegramGroupCache.get(device.phone);
    if (!cached || now() - cached.at > 60000) {
      const list = await listTelegramGroups(device.phone);
      if (!list) throw new AppError(409, "אי אפשר לקרוא את הקבוצות מהטלגרם כרגע. נסה שוב בעוד רגע.");
      cached = { at: now(), list };
      telegramGroupCache.set(device.phone, cached);
    }
    return { groups: cached.list };
  }

  async function sendGuide({ device }) {
    if (!telegram) throw new AppError(501, "טלגרם לא זמין בשרת");
    if (now() - (telegramGuideAt.get(device.phone) || 0) < TELEGRAM_GUIDE_GAP_MS) {
      throw new AppError(429, "המדריך כבר נשלח. בדוק בוואטסאפ, או נסה שוב בעוד דקה.");
    }
    telegramGuideAt.set(device.phone, now());
    if (!(await sendTelegramGuide(device.phone))) {
      telegramGuideAt.delete(device.phone);
      throw new AppError(503, "הבוט לא הצליח לשלוח כרגע. נסה שוב בעוד רגע.");
    }
    return {};
  }

  async function report({ device, body }) {
    const text = String(body.text ?? "").trim();
    if (text.length < 3) throw new AppError(400, "כתוב מה קרה");
    if (text.length > MAX_REPORT_TEXT) throw new AppError(400, `עד ${MAX_REPORT_TEXT} תווים`);
    reports.check(device.phone);
    const data = store.driver(device.phone);
    // הנסיעה האחרונה שהגיעה לנהג, או זו שהוא בחר מהרשימה
    const ride = (body.rideId && data.rides.find((r) => r.id === String(body.rideId)))
      || [...data.rides].reverse().find((r) => !r.manual) || null;
    const message = buildReport({
      phone: device.phone,
      name: getProfile(device.phone)?.name,
      text,
      ride,
      search: getSearch().get(device.phone),
      filters: readFilters(data.filters),
      device: cleanDeviceInfo(body.device),
      telegram: telegramState(device.phone).connected,
      describe: describeSearch,
      at: now(),
    });
    let sent = false;
    try {
      sent = await sendReport(device.phone, message);
    } catch (err) {
      onError(err);
    }
    if (!sent) throw new AppError(503, "הדיווח לא נשלח. ודא שיש חיבור ונסה שוב.");
    reports.record(device.phone);
    return {};
  }

  async function groups({ device }) {
    let cached = groupCache.get(device.phone);
    if (!cached || now() - cached.at > 60000) {
      const list = await listGroups(device.phone);
      if (!list) throw new AppError(409, "אי אפשר לקרוא את הקבוצות כרגע. ודא שהוואטסאפ מחובר ונסה שוב.");
      cached = { at: now(), list };
      groupCache.set(device.phone, cached);
    }
    return { groups: cached.list };
  }

  function publicRide(ride) {
    const { alertId, chatJid, contactIsSender, pickupCity, pickupPhrase, dropCity, dropPhrase, matchSearch, matchReason, also, ...rest } = withContact(ride);
    rest.canChat = Boolean(rest.contact || chatJid);
    if (also) {
      const { alertId: a, chatJid: c, contactIsSender: s, ...other } = also;
      rest.also = other;
    }
    rest.feeAmount = feeOf(ride);
    return { ...rest, canClaim: ride.status === "new" && now() - ride.at < CLAIM_WINDOW_MS };
  }

  // נסיעה מאוחדת שרק במקור השני שלה יש סדרן לפנות אליו: הצ'אט והחיוג דרכו
  function withContact(ride) {
    if (!ride?.also || ride.contact || ride.chatJid) return ride;
    const { contact, chatJid, contactIsSender, alertId } = ride.also;
    return contact || chatJid ? { ...ride, contact, chatJid, contactIsSender, alertId } : ride;
  }

  // הנהג ביקש דרך המקור השני: הוא הופך לראשי, כדי שהצ'אט, האישור של הסדרן והפרטים יהיו שלו
  function useSource(ride, source) {
    if (!ride.also || ride.also.source !== source) return;
    const first = pickSource(ride);
    Object.assign(ride, ride.also);
    ride.also = first;
  }

  // אותה נסיעה הגיעה גם מהמקור השני (טלגרם / וואטסאפ): נוספת לנסיעה שכבר נשלחה, בלי התראה שנייה
  function addSource(rawPhone, alertId, rideData, twinAlertId) {
    try {
      const phone = normalizeMobile(rawPhone);
      const ride = phone && alertId ? store.driver(phone).rides.find((r) => r.alertId === alertId) : null;
      if (!ride || ride.status !== "new" || ride.also) return false;
      const also = pickSource({ ...describeRide(rideData), alertId: twinAlertId });
      if (also.source === ride.source) return false;
      ride.also = also;
      if (isFavorite(phone, rideData)) ride.favorite = true;
      store.changed(phone);
      for (const waiter of [...waiters.values()]) if (waiter.phone === phone) waiter.finish();
      return true;
    } catch (err) {
      onError(err);
      return false;
    }
  }

  // נקרא מהבוט לפני השליחה בוואטסאפ, כדי שההתראה לא תמתין לו
  function addRide(rawPhone, rideData) {
    try {
      const phone = normalizeMobile(rawPhone);
      if (!phone || !isApproved(phone)) return null;
      const ride = store.addRide(phone, {
        ...describeRide(rideData),
        favorite: isFavorite(phone, rideData),
        id: crypto.randomBytes(9).toString("base64url"),
        at: now(),
        status: "new",
        alertId: null,
      });
      // מונה לפי יום לסיכום השבועי: התראות ישנות נמחקות מהרשימה, המונה נשאר
      const data = store.driver(phone);
      const day = israelDate(now());
      data.daily ||= {};
      data.daily[day] = { ...data.daily[day], received: (data.daily[day]?.received || 0) + 1 };
      for (const old of Object.keys(data.daily).sort().slice(0, -60)) delete data.daily[old];
      for (const waiter of [...waiters.values()]) if (waiter.phone === phone) waiter.finish();
      return { phone, id: ride.id };
    } catch (err) {
      // תקלה באפליקציה לעולם לא עוצרת את הבוט
      onError(err);
      return null;
    }
  }

  function linkAlert(handle, alertId) {
    if (!handle || !alertId) return;
    const ride = store.driver(handle.phone).rides.find((r) => r.id === handle.id);
    if (!ride) return;
    ride.alertId = alertId;
    store.changed(handle.phone);
  }

  // אותה נסיעה הגיעה מקבוצה מועדפת: הנסיעה באפליקציה מציגה את הקבוצה הזו
  function moveRideGroup(rawPhone, alertId, { group, groupJid }) {
    try {
      const phone = normalizeMobile(rawPhone);
      if (!phone || !alertId) return false;
      const ride = store.driver(phone).rides.find((r) => r.alertId === alertId);
      if (!ride) return false;
      ride.group = group || ride.group;
      ride.groupJid = groupJid || ride.groupJid;
      ride.preferred = true;
      store.changed(phone);
      for (const waiter of [...waiters.values()]) if (waiter.phone === phone) waiter.finish();
      return true;
    } catch (err) {
      onError(err);
      return false;
    }
  }

  // מסונכרן גם כשהנהג תופס מוואטסאפ או מהאתר
  function markRequested(rawPhone, alertId) {
    try {
      const phone = normalizeMobile(rawPhone);
      if (!phone || !alertId) return;
      const ride = store.driver(phone).rides.find((r) => hasAlert(r, alertId));
      if (!ride || ride.status !== "new") return;
      if (ride.also?.alertId === alertId) useSource(ride, ride.also.source);
      ride.status = "requested";
      ride.requestedAt = now();
      store.changed(phone);
    } catch (err) {
      onError(err);
    }
  }

  // כל הנסיעות שהנהג ביקש (מהאפליקציה, מוואטסאפ, מטלגרם או בקישור), לסיכום השבועי של המנהל
  function requestedRides(rawPhone) {
    const phone = normalizeMobile(rawPhone);
    return phone ? store.driver(phone).rides.filter((r) => r.requestedAt) : [];
  }

  // הנסיעות האחרונות שהגיעו לנהג מהחיפוש (לא ידניות), החדשה ראשונה. לאתר הניהול
  function recentRides(rawPhone, limit = 50) {
    const phone = normalizeMobile(rawPhone);
    if (!phone) return [];
    const max = Math.min(200, Math.max(1, Number(limit) || 50));
    return store.driver(phone).rides
      .filter((r) => !r.manual)
      .slice(-max)
      .reverse()
      .map((r) => ({
        id: r.id,
        at: r.at,
        text: r.text || "",
        group: r.group || "",
        dispatcher: r.dispatcher || "",
        source: r.source || "whatsapp",
        from: r.from || "",
        to: r.to || "",
        price: r.checked ? r.price ?? null : null,
        status: r.status,
        removed: Boolean(r.removed),
        search: r.matchSearch || "",
        reason: r.matchReason || "",
      }));
  }

  // חלון חסימת הודעות חוזרות שהנהג בחר (ברירת מחדל 5 דקות)
  function dedupeMinutesOf(rawPhone) {
    try {
      const phone = normalizeMobile(rawPhone);
      return phone ? readFilters(store.driver(phone).filters).dedupeMinutes : null;
    } catch {
      return null;
    }
  }

  // לאחד את אותה נסיעה מטלגרם ומוואטסאפ (ברירת המחדל), או לקבל כל מקור בנפרד
  function mergesSources(rawPhone) {
    try {
      const phone = normalizeMobile(rawPhone);
      return !phone || readFilters(store.driver(phone).filters).mergeSources;
    } catch {
      return true;
    }
  }

  // הנהג ענה בבוט "קיבלתי" / "לא קיבלתי" (ואם למחוק). אותה רשומה כמו באפליקציה
  function setOutcomeByAlert(rawPhone, alertId, status, { remove = false } = {}) {
    try {
      const phone = normalizeMobile(rawPhone);
      if (!phone || !alertId || !OUTCOMES.has(status)) return false;
      const ride = store.driver(phone).rides.find((r) => hasAlert(r, alertId));
      if (!ride) return false;
      ride.status = status;
      if (status === "got") ride.removed = false;
      if (remove) ride.removed = true;
      store.changed(phone);
      for (const waiter of [...waiters.values()]) if (waiter.phone === phone) waiter.finish();
      return true;
    } catch (err) {
      onError(err);
      return false;
    }
  }

  // ציטוט, הודעה זמנית וכו': ההודעה עצמה
  function unwrapMessage(message) {
    let m = message;
    for (let i = 0; i < 4 && m; i++) {
      const inner = m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m.deviceSentMessage?.message;
      if (!inner) break;
      m = inner;
    }
    return m;
  }

  // מספרי טלפון בהודעה של הסדרן: בטקסט או בכרטיס איש קשר
  function customerPhones(message, text) {
    const contacts = message?.contactsArrayMessage?.contacts || (message?.contactMessage ? [message.contactMessage] : []);
    const vcards = contacts.flatMap((c) => String(c?.vcard || "").split(/\r?\n/).filter((l) => /TEL/i.test(l)).map((l) => l.slice(l.lastIndexOf(":") + 1)));
    return findPhones([text.slice(0, 500), ...vcards].join(" , "));
  }

  // הסדרן אישר: "ק", "קיבלת", "שלך"... או שלח מספר של לקוח, בפרטי, מהסדרן של נסיעה שהנהג ביקש. רק סימון, בלי לשמור תוכן
  function detectApproval(upsert, rawPhone) {
    try {
      if (upsert?.type !== "notify") return;
      const phone = normalizeMobile(rawPhone);
      if (!phone || !isApproved(phone) || !hasDevice(phone)) return;
      const data = store.driver(phone);
      const waiting = data.rides.filter((r) => r.status === "requested" && now() - (r.requestedAt || r.at) < APPROVAL_WINDOW_MS);
      if (!waiting.length) return;
      for (const m of upsert.messages || []) {
        if (m?.key?.fromMe || !m.message) continue;
        const jid = String(m.key.remoteJid || "");
        if (!/@(s\.whatsapp\.net|lid)$/.test(jid)) continue;
        const message = unwrapMessage(m.message);
        const body = message?.conversation || message?.extendedTextMessage?.text || "";
        const text = String(body).trim();
        const ids = [jid, m.key.senderPn, m.key.remoteJidAlt, m.key.participantPn]
          .filter(Boolean).map((j) => String(j).split("@")[0].split(":")[0]);
        const word = text && text.length <= 40 && APPROVAL_RE.test(text);
        const phones = word ? [] : customerPhones(message, text);
        if (!word && !phones.length) continue;
        const ride = [...waiting].reverse().find((r) => [r, r.also].some((s) =>
          s && ((s.contact && ids.includes(String(s.contact))) || (s.chatJid && ids.includes(String(s.chatJid).split("@")[0])))));
        if (!ride) continue;
        // הסדרן שלח מספר של לקוח (בטקסט או ככרטיס איש קשר) = הנסיעה שלך. לא המספר של הסדרן עצמו
        const own = new Set([...ids, String(ride.contact || ""), String(ride.also?.contact || ""), String(phone)].filter((id) => /^972\d{8,9}$/.test(id)).map((id) => id.replace(/^972/, "0")));
        if (!word && !phones.some((p) => !own.has(p))) continue;
        ride.status = "got";
        ride.approvedAt = now();
        ride.approvedBy = word ? "word" : "phone";
        data.approvalSeq = Math.max(now(), (data.approvalSeq || 0) + 1);
        ride.approvalSeq = data.approvalSeq;
        store.changed(phone);
        for (const waiter of [...waiters.values()]) if (waiter.phone === phone) waiter.finish();
        // תקלה בשליחה לוואטסאפ לא מבטלת את האישור באפליקציה
        Promise.resolve()
          .then(() => onApproved(phone, { from: ride.from || "", to: ride.to || "", spoken: ride.spoken || "", dispatcher: ride.dispatcher || "", contact: ride.contact || "", by: ride.approvedBy, alertId: ride.alertId || null }))
          .catch((err) => onError(err));
      }
    } catch (err) {
      onError(err);
    }
  }

  function findRide(phone, id) {
    const ride = store.driver(phone).rides.find((r) => r.id === id);
    if (!ride) throw new AppError(404, "הנסיעה לא נמצאה");
    return ride;
  }

  function events({ req, res, device, query }) {
    const data = store.driver(device.phone);
    const after = Number(query.get("after")) || 0;
    // הודעה חדשה בצ'אט: רק מספר. התראה עליה רק כשיש חיפוש פעיל
    const chatAfter = Number(query.get("chat")) || 0;
    const apprAfter = Number(query.get("appr")) || 0;
    const pubAfter = Number(query.get("pub")) || 0;
    const feed = () => publishFeed.get(device.phone) || { seq: 0, items: [] };
    const chatSignal = () => {
      const seq = chats.incomingSeq(device.id, device.phone);
      // הפצה פעילה = כמו "פנוי": הודעות נכנסות בצ'אטים מקפיצות התראה
      return seq ? { seq, notify: Boolean(getSearch().get(device.phone)?.active) || publishActive(device.phone) } : null;
    };
    // בלי חיפוש פעיל הטלפון עוצר את החיבור ברקע וחוסך סוללה
    // גם הפצה פעילה מחזיקה את החיבור, כדי שמבקשים יגיעו כהתראה
    const searching = () => Boolean(getSearch().get(device.phone)?.active) || publishActive(device.phone);
    // חיפוש שזז עם הנהג: רק אז הטלפון שולח מיקום
    const live = () => Boolean(liveOf(getSearch().get(device.phone)));
    // חיבור ראשון מקבל רק סמן, בלי הצפה של נסיעות ישנות
    if (!after) return { cursor: data.seq || now(), rides: [], chat: chatSignal(), searching: searching(), live: live(), apprSeq: data.approvalSeq || 0, approvals: [], pubSeq: feed().seq, pubs: [] };
    const collect = () => {
      const fresh = data.rides.filter((r) => r.seq > after);
      return {
        cursor: fresh.reduce((max, r) => Math.max(max, r.seq), after),
        // נסיעה שנרשמה ידנית לא מקפיצה התראה
        rides: fresh.filter((r) => r.status === "new" && now() - r.at < NOTIFY_MAX_AGE_MS).slice(-40).map(publicRide),
        chat: chatSignal(),
        searching: searching(),
        live: live(),
        apprSeq: data.approvalSeq || 0,
        approvals: data.rides
          .filter((r) => r.approvalSeq > apprAfter && now() - r.approvedAt < NOTIFY_MAX_AGE_MS)
          .map((r) => ({ id: r.id, from: r.from || "", to: r.to || "", spoken: r.spoken || "", dispatcher: r.dispatcher || "", group: r.group || "", by: r.approvedBy || "word" })),
        pubSeq: feed().seq,
        pubs: feed().items.filter((i) => i.seq > pubAfter),
      };
    };
    const ready = collect();
    const requested = Number(query.get("wait"));
    const waitSec = Math.min(MAX_WAIT_SEC, Math.max(0, Number.isFinite(requested) ? requested : 0));
    const newChat = query.has("chat") && (ready.chat?.seq || 0) > chatAfter;
    const newApproval = query.has("appr") && ready.apprSeq > apprAfter;
    const newPub = query.has("pub") && ready.pubSeq > pubAfter;
    if (ready.cursor > after || newChat || newApproval || newPub || !waitSec) return ready;

    waiters.get(device.id)?.finish(); // בקשה ממתינה אחת לכל מכשיר
    return new Promise((resolve) => {
      const waiter = { phone: device.phone };
      waiter.finish = () => {
        clearTimeout(timer);
        res.off("close", waiter.finish);
        if (waiters.get(device.id) === waiter) waiters.delete(device.id);
        resolve(collect());
      };
      const timer = setTimeout(waiter.finish, waitSec * 1000);
      res.on("close", waiter.finish);
      waiters.set(device.id, waiter);
    });
  }

  // ---------- הפצת נסיעה ----------
  function publisher() {
    const p = getPublisher();
    if (!p) throw new AppError(501, "הפצה לא זמינה בשרת");
    return p;
  }

  async function viaPublisher(fn) {
    try {
      return await fn(publisher());
    } catch (err) {
      if (err?.status && !(err instanceof AppError)) throw new AppError(err.status, err.message);
      throw err;
    }
  }

  function publishActive(phone) {
    const p = getPublisher();
    if (!p) return false;
    // בזמן הפצה הנהג "פנוי": הודעות פרטיות נכנסות לאפליקציה. בזמן השליחה, חצי שעה אחריה,
    // ועד 3 שעות כל עוד הנסיעה פתוחה (לא נסגרה ואף אחד לא ביצע), כי מבקשים עונים גם מאוחר
    return p.jobs(phone).some((j) => j.state === "sending" || now() - j.createdAt < 30 * 60 * 1000
      || (!j.closed && !j.doneBy && now() - j.createdAt < 3 * 60 * 60 * 1000));
  }

  function publishState(phone) {
    const p = publisher();
    return {
      lists: p.getLists(phone),
      jobs: p.jobs(phone),
      connected: getSession(phone)?.status === "connected",
      limits: { maxGroups: p.maxGroupsFor ? p.maxGroupsFor(phone) : 25, perHour: 6 },
      settings: p.getSettings(phone),
      // מהירות הפצה, היסטוריית שינויים, וקבוצות שחסומות לקבלת נסיעות (הפרסום אליהן ממשיך)
      speeds: Object.entries(SPEEDS).map(([id, s]) => ({ id, label: s.label, note: s.note })),
      history: p.history ? p.history(phone) : [],
      blockedGroups: readFilters(store.driver(phone).filters).blockedGroups.filter((id) => id.endsWith("@g.us")),
      thanksPreview: p.previewThanks(phone),
      // לעריכת ההודעה: נקודת התחלה עם שדות, ורשימת השדות
      defaultTemplate: p.defaultTemplate(phone),
      templateFields: p.templateFields,
      // מעקב עמלות (בלי הרשימות המלאות, שנטענות במסך העמלות)
      fees: p.feesOf ? (({ unpaidCount, unpaidSum, month }) => ({ unpaidCount, unpaidSum, month }))(p.feesOf(phone)) : null,
    };
  }

  // נקרא מהבוט בכל אירוע הפצה. מבקש וסיכום מגיעים לטלפון כהתראה
  function publishEvent(rawPhone, event) {
    try {
      const phone = normalizeMobile(rawPhone);
      if (!phone || !hasDevice(phone) || !["request", "finished", "signal"].includes(event?.type)) return;
      const feed = publishFeed.get(phone) || { seq: 0, items: [] };
      feed.seq = Math.max(feed.seq + 1, now());
      const job = event.job || {};
      const item = { seq: feed.seq, type: event.type, jobId: job.id || "", state: job.state || "", stopReason: job.stopReason || "", sent: job.sent || 0, total: job.groups?.length || 0, pending: job.pending || 0 };
      if (event.type === "request") Object.assign(item, { name: event.requester?.name || "", phone: event.requester?.phone || "", group: event.requester?.group || "", text: event.requester?.text || "" });
      // "מ" / "ס" מהמבקש. בלי מצב ההפצה, כדי שגרסה ישנה של האפליקציה לא תציג אותו כ"ההפצה הסתיימה"
      if (event.type === "signal") Object.assign(item, { state: "", stopReason: "", signal: event.signal || "", name: event.requester?.name || "", ride: String(job.text || "").split("\n").map((l) => l.trim()).find(Boolean) || "" });
      feed.items = [...feed.items, item].slice(-20);
      publishFeed.set(phone, feed);
      for (const waiter of [...waiters.values()]) if (waiter.phone === phone) waiter.finish();
    } catch (err) {
      onError(err);
    }
  }

  // התקדמות השליחה: המסך הפתוח מתעדכן בעצמו (GET /publish)
  function publishChanged() {}

  // ---------- עמלת הסדרן מהבוט ("תותים") ----------
  // הנסיעה לפי ההתראה בוואטסאפ: מחיר (רק אם נבדק או שהנהג הקליד), העמלה שנקבעה ואחוז ברירת המחדל
  function feeInfoByAlert(rawPhone, alertId) {
    const phone = normalizeMobile(rawPhone);
    if (!phone || !alertId) return null;
    const data = store.driver(phone);
    const ride = data.rides.find((r) => hasAlert(r, alertId));
    if (!ride) return null;
    const price = ride.checked || ride.status === "done" ? Number(ride.price) || 0 : 0;
    const route = ride.from && ride.to && ride.from !== ride.to ? `${ride.from} ← ${ride.to}` : ride.from || ride.to || "";
    return { alertId, price, route, fee: ride.fee || null, amount: feeOf({ ...ride, price }), label: feeLabel({ ...ride, price }), defaultPct: defaultPct(data.feePct) };
  }

  /** fee כמו באפליקציה ({ pct } / { amount } / { none }). מחזיר את המצב החדש, או null כשהנסיעה לא נמצאה */
  function setFeeByAlert(rawPhone, alertId, fee) {
    const phone = normalizeMobile(rawPhone);
    if (!phone || !alertId) return null;
    const ride = store.driver(phone).rides.find((r) => hasAlert(r, alertId));
    if (!ride) return null;
    ride.fee = cleanFee(fee);
    if (!ride.fee) delete ride.fee;
    store.changed(phone);
    for (const waiter of [...waiters.values()]) if (waiter.phone === phone) waiter.finish();
    return feeInfoByAlert(phone, alertId);
  }

  function setDefaultFee(rawPhone, pct) {
    const phone = normalizeMobile(rawPhone);
    if (!phone) return null;
    const fee = cleanFee({ pct });
    store.driver(phone).feePct = fee.pct;
    store.changed(phone);
    return fee.pct;
  }
  const defaultFeeOf = (rawPhone) => {
    const phone = normalizeMobile(rawPhone);
    return defaultPct(phone ? store.driver(phone).feePct : null);
  };
  const monthStats = (rawPhone) => {
    const phone = normalizeMobile(rawPhone);
    return phone ? statsFor(phone) : null;
  };

  // ---------- סיכום שבועי ----------
  function weekStats(rawPhone, { previous = false } = {}) {
    const phone = normalizeMobile(rawPhone);
    if (!phone) return null;
    const days = weekDays(now(), { previous });
    const data = store.driver(phone);
    let publish = { published: 0, requesters: 0, given: 0, done: 0 };
    try {
      publish = getPublisher()?.statsFor?.(phone, days) || publish;
    } catch (err) {
      onError(err);
    }
    return { days, range: rangeText(days), rides: rideWeekStats(data.rides, data.daily, days), publish };
  }
  const isWeeklyOff = (rawPhone) => {
    const phone = normalizeMobile(rawPhone);
    return phone ? Boolean(store.driver(phone).weeklyOff) : true;
  };
  function setWeeklyOff(rawPhone, off) {
    const phone = normalizeMobile(rawPhone);
    if (!phone) return false;
    store.driver(phone).weeklyOff = Boolean(off);
    store.changed(phone);
    return Boolean(off);
  }

  // ---------- נוסח ההודעות של הנהג (התראה שמקבל, נסיעה שמפיץ). נשמר פעם אחת ולתמיד ----------
  function getStyle(rawPhone) {
    const phone = normalizeMobile(rawPhone);
    const style = phone ? store.driver(phone).style || {} : {};
    return { alert: style.alert || "", post: style.post || "" };
  }
  function setStyle(rawPhone, { alert, post } = {}) {
    const phone = normalizeMobile(rawPhone);
    if (!phone) throw new AppError(400, "מספר לא תקין");
    const data = store.driver(phone);
    const next = { ...getStyle(phone) };
    try {
      if (alert !== undefined) next.alert = cleanTemplate(alert);
      if (post !== undefined) next.post = cleanTemplate(post);
    } catch (err) {
      throw new AppError(400, err.message);
    }
    data.style = next;
    store.changed(phone);
    store.flush();
    return next;
  }
  function styleState(phone) {
    const style = getStyle(phone);
    const name = getProfile(phone)?.name || "";
    const sampleAlert = { cleanedText: "שמש ים 180\nריש לקיש 12", groupName: "נהגי בית שמש", senderName: "משה", senderPhone: "0521234567" };
    return {
      ...style,
      // ערכים לדוגמה לכל שדה: האפליקציה מציגה מהם תצוגה חיה בזמן העריכה
      samples: {
        alert: alertValues(sampleAlert, { rideNo: 1234 }),
        post: postValues({ text: "שמש ים 180\nריש לקיש 12", name, phone, id: "4821" }),
      },
      defaults: { alert: DEFAULT_ALERT_TEMPLATE, post: DEFAULT_POST_TEMPLATE },
      fields: { alert: ALERT_FIELDS, post: POST_FIELDS },
      preview: {
        alert: buildRideAlertText({ cleanedText: "שמש ים 180\nריש לקיש 12", groupName: "נהגי בית שמש", senderName: "משה", senderPhone: "0521234567" }, { rideNo: 1234, template: style.alert }),
        post: buildPostText({ text: "שמש ים 180\nריש לקיש 12", name, phone, id: "4821" }, style.post),
      },
    };
  }

  // ---------- חסימת קבוצה לקבלת נסיעות ----------
  function setGroupBlocked(rawPhone, id, blocked) {
    const phone = normalizeMobile(rawPhone);
    if (!phone || !/^[\d-]{5,40}@g\.us$/.test(id)) throw new AppError(400, "קבוצה לא תקינה");
    const data = store.driver(phone);
    const current = readFilters(data.filters).blockedGroups.filter((g) => g !== id);
    data.filters = checked(() => parseFilters({ blockedGroups: blocked ? [...current, id] : current }, data.filters));
    store.changed(phone);
    store.flush();
    return data.filters.blockedGroups.includes(id);
  }

  // ---------- סדרנים ותחנות חסומים: הנסיעות שלהם לא מגיעות (גם לא בוואטסאפ) ----------
  function dispatcherBlocksOf(rawPhone) {
    const phone = normalizeMobile(rawPhone);
    const f = readFilters(phone ? store.driver(phone).filters : null);
    return { phones: [...f.blockedDispatchers], stations: [...f.blockedStations] };
  }
  function blocksDispatchers(rawPhone) {
    const { phones, stations } = dispatcherBlocksOf(rawPhone);
    return phones.length > 0 || stations.length > 0;
  }
  // kind: "phone" (מספר) או "station" (שם תחנה). מחזיר את הערך כפי שנשמר
  function setDispatcherBlocked(rawPhone, kind, value, blocked = true) {
    const phone = normalizeMobile(rawPhone);
    if (!phone) throw new AppError(400, "נהג לא תקין");
    const key = kind === "station" ? "blockedStations" : "blockedDispatchers";
    const clean = kind === "station" ? cleanStation(value) : normalizeMobile(value);
    if (!clean) throw new AppError(400, kind === "station" ? "שם התחנה לא תקין" : "מספר הסדרן לא תקין");
    const data = store.driver(phone);
    const same = (v) => (kind === "station" ? sameStation(v, clean) : v === clean);
    const current = readFilters(data.filters)[key].filter((v) => !same(v));
    data.filters = checked(() => parseFilters({ [key]: blocked ? [...current, clean] : current }, data.filters));
    store.changed(phone);
    store.flush();
    return clean;
  }

  // ---------- סוג רכב: נסיעות שמבקשות רכב שאין לנהג לא מגיעות (גם לא בוואטסאפ) ----------
  function hiddenVehiclesOf(rawPhone) {
    const phone = normalizeMobile(rawPhone);
    return phone ? [...readFilters(store.driver(phone).filters).hideVehicles] : [];
  }
  function setHiddenVehicles(rawPhone, { hide = [], unhide = [] }) {
    const phone = normalizeMobile(rawPhone);
    if (!phone) throw new AppError(400, "נהג לא תקין");
    const data = store.driver(phone);
    const next = new Set(readFilters(data.filters).hideVehicles);
    for (const key of hide) next.add(key);
    for (const key of unhide) next.delete(key);
    data.filters = checked(() => parseFilters({ hideVehicles: [...next] }, data.filters));
    store.changed(phone);
    store.flush();
    return [...data.filters.hideVehicles];
  }

  // ---------- קבוצות מועדפות: אותה נסיעה מכמה קבוצות מגיעה מהמועדפת ----------
  function preferredGroupsOf(rawPhone) {
    const phone = normalizeMobile(rawPhone);
    return phone ? readFilters(store.driver(phone).filters).preferredGroups : [];
  }
  function setGroupPreferred(rawPhone, id, on) {
    const phone = normalizeMobile(rawPhone);
    if (!phone || !/^[\d-]{5,40}@g\.us$/.test(id)) throw new AppError(400, "קבוצה לא תקינה");
    const data = store.driver(phone);
    const current = readFilters(data.filters).preferredGroups.filter((g) => g !== id);
    data.filters = checked(() => parseFilters({ preferredGroups: on ? [...current, id] : current }, data.filters));
    store.changed(phone);
    store.flush();
    return data.filters.preferredGroups.includes(id);
  }

  // ---------- סדרנים מועדפים: הנסיעות שלהם מגיעות מסומנות ⭐ ----------
  const MAX_FAVORITES = 50;
  function favoritesOf(rawPhone) {
    const phone = normalizeMobile(rawPhone);
    return phone ? [...(store.driver(phone).favorites || [])] : [];
  }
  function setFavorite(rawPhone, dispatcher, on = true, name = "") {
    const phone = normalizeMobile(rawPhone);
    const who = normalizeMobile(dispatcher);
    if (!phone || !who) throw new AppError(400, "מספר הסדרן לא תקין");
    const data = store.driver(phone);
    const list = (data.favorites || []).filter((f) => f.phone !== who);
    if (on) {
      if (list.length >= MAX_FAVORITES) throw new AppError(400, `עד ${MAX_FAVORITES} סדרנים מועדפים`);
      list.push({ phone: who, name: String(name || "").replace(/\s+/g, " ").trim().slice(0, 40), at: now() });
    }
    data.favorites = list;
    store.changed(phone);
    store.flush();
    return [...list];
  }
  // הנסיעה מסדרן מועדף: לפי המספר של השולח, או המספר שכתוב בנסיעה
  function isFavorite(rawPhone, rideData = {}) {
    const favs = favoritesOf(rawPhone);
    if (!favs.length) return false;
    const text = String(rideData.rawText || rideData.cleanedText || "");
    const numbers = [rideData.senderPhone, ...(text.match(/(?:\+?972|0)5\d[-\s]?\d{3}[-\s]?\d{4}/g) || [])].map(normalizeMobile).filter(Boolean);
    return favs.some((f) => numbers.includes(f.phone));
  }

  // ---------- גרסת האפליקציה והצעת עדכון ----------
  // מוחזר רק כשיש גרסה חדשה מזו שבטלפון. גרסה לא ידועה (אפליקציה ישנה) = מציעים
  function updateFor(version) {
    let latest = null;
    try {
      latest = latestApp();
    } catch (err) {
      onError(err);
    }
    if (!latest?.version || (version && compareVersions(version, latest.version) >= 0)) return null;
    return { version: latest.version, notes: Array.isArray(latest.notes) ? latest.notes.slice(0, 12) : [], url: latest.url || "" };
  }
  function appSeen(phone, version) {
    try {
      onAppRequest(phone, version);
    } catch (err) {
      onError(err);
    }
    // אפליקציה ישנה (בלי מסך הצעת עדכון): הודעה בוואטסאפ, פעם אחת לכל גרסה חדשה
    if (version) return;
    const update = updateFor("");
    if (!update) return;
    const data = store.driver(phone);
    if (data.updateOffered === update.version) return;
    data.updateOffered = update.version;
    store.changed(phone);
    Promise.resolve().then(() => suggestUpdate(phone, update)).catch(onError);
  }

  // ---------- פניות למנהל ----------
  function requireSupport() {
    if (!support) throw new AppError(501, "פניות למנהל לא זמינות בשרת");
    return support;
  }
  async function viaSupport(fn) {
    try {
      return await fn(requireSupport());
    } catch (err) {
      if (err?.status && !(err instanceof AppError)) throw new AppError(err.status, err.message);
      throw err;
    }
  }

  // ---------- מנוי ----------
  function billingState(phone) {
    if (!billing) return { enabled: false };
    const s = billing.settings();
    if (!s.enabled) return { enabled: false };
    const v = billing.ensure(phone);
    return {
      enabled: true,
      status: v.status,
      label: v.label,
      end: v.end,
      endText: v.endText,
      daysLeft: v.daysLeft,
      blocked: v.blocked,
      price: v.price,
      payPhone: s.payPhone,
      pending: Boolean(v.pendingClaim),
      lastPayment: v.lastPayment ? { at: v.lastPayment.at, amount: v.lastPayment.amount } : null,
      info: billing.text("payInfo", phone),
    };
  }
  // מנוי שהסתיים: אין נסיעות, חיפוש או הפצה עד החידוש
  function requireActive(phone) {
    if (billing?.isBlocked(phone)) throw new AppError(402, "המנוי הסתיים. לחידוש: הגדרות > מנוי ותשלום");
  }
  const guarded = (fn) => (args) => {
    requireActive(args.device.phone);
    return fn(args);
  };

  function linkOf() {
    if (!whatsapp) throw new AppError(501, "חיבור וואטסאפ מהאפליקציה לא זמין בשרת");
    return whatsapp;
  }

  // יש לנהג טלפון שמחובר לאפליקציה
  function usesApp(rawPhone) {
    const phone = normalizeMobile(rawPhone);
    return Boolean(phone) && [...store.devices.values()].some((d) => d.phone === phone);
  }

  const publicRoutes = {
    "POST /auth/request": ({ body, ip }) => auth.requestCode(body.phone, ip),
    "POST /auth/verify": ({ body }) => auth.verifyCode(body.challengeId, body.code, body.device),
  };

  const privateRoutes = {
    "GET /me": ({ device, appVersion }) => ({
      phone: device.phone,
      ...getProfile(device.phone),
      search: getSearch().get(device.phone),
      botOnline: isMainBotOnline(),
      serverTime: now(),
      features: { liveSearch: true, linkWhatsapp: Boolean(whatsapp), multiSearch: true, nearSearch: true, filters: true, chats: true, report: true, telegramGroups: true, publish: Boolean(getPublisher()), week: true, style: true, billing: Boolean(billing), support: Boolean(support), prefsBackup: true, mergeSources: true },
      // גרסה חדשה של האפליקציה (לא חובה לעדכן)
      appUpdate: updateFor(appVersion),
      support: support ? { unread: support.driverUnread(device.phone) } : null,
      filters: readFilters(store.driver(device.phone).filters),
      chatsReady: chats.isReady(device.id),
      chatsAnytime: store.driver(device.phone).chatsAnytime === true,
      stats: statsFor(device.phone),
      feePct: defaultPct(store.driver(device.phone).feePct),
      telegram: telegramState(device.phone),
      billing: billingState(device.phone),
      weeklyOff: isWeeklyOff(device.phone),
    }),
    "GET /week": ({ device }) => ({
      week: weekStats(device.phone),
      lastWeek: weekStats(device.phone, { previous: true }),
      weeklyOff: isWeeklyOff(device.phone),
    }),
    "POST /week/settings": ({ device, body }) => ({ weeklyOff: setWeeklyOff(device.phone, body.off === true) }),
    // הודעות פרטיות באפליקציה: true = כל הזמן, false (ברירת המחדל) = רק בזמן חיפוש
    "POST /chats/settings": ({ device, body }) => {
      const data = store.driver(device.phone);
      data.chatsAnytime = body.anytime === true;
      store.changed(device.phone);
      return { chatsAnytime: data.chatsAnytime };
    },
    // הגדרות שנשמרות בטלפון (תצוגה, הקראה, תשובות מוכנות): עותק לפי מספר הנהג, שחוזר אחרי התקנה מחדש
    "GET /prefs": ({ device }) => ({ saved: store.driver(device.phone).appPrefs || null }),
    "POST /prefs": ({ device, body }) => {
      const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
      if (!isObject(body.page) || !isObject(body.phone)) throw new AppError(400, "ההגדרות לא תקינות");
      const saved = { page: body.page, phone: body.phone };
      if (JSON.stringify(saved).length > MAX_PREFS_CHARS) throw new AppError(413, "יותר מדי הגדרות לשמירה");
      store.driver(device.phone).appPrefs = saved;
      store.changed(device.phone);
      return {};
    },
    "GET /whatsapp": ({ device }) => ({ link: linkOf().status(device.phone) }),
    "POST /whatsapp": ({ device, body }) => ({ link: linkOf().start(device.phone, { fresh: body.fresh === true }) }),
    "GET /style": ({ device }) => ({ style: styleState(device.phone) }),
    "POST /style": ({ device, body }) => {
      setStyle(device.phone, {
        alert: body.alert === undefined ? undefined : String(body.alert),
        post: body.post === undefined ? undefined : String(body.post),
      });
      return { style: styleState(device.phone) };
    },
    "GET /billing": ({ device }) => ({ billing: billingState(device.phone) }),
    // פניות למנהל: הנהג כותב, המנהל עונה באתר או בוואטסאפ, והתשובה מגיעה לכאן ולוואטסאפ של הנהג
    "GET /support": ({ device }) => viaSupport((s) => ({ tickets: s.driverTickets(device.phone) })),
    "POST /support": ({ device, body, appVersion }) => viaSupport(async (s) => {
      const r = await s.fromDriver(device.phone, {
        text: String(body.text ?? ""),
        id: body.id ? Number(body.id) : undefined,
        name: getProfile(device.phone)?.name || "",
        appVersion,
      });
      return { ticket: r.ticket, delivered: r.delivered, tickets: s.driverTickets(device.phone) };
    }),
    "POST /support/seen": ({ device, body }) => viaSupport((s) => ({ ticket: s.seenByDriver(device.phone, Number(body.id)) })),
    // "שילמתי": בקשה למנהל. הצילום עצמו נשלח לבוט בוואטסאפ
    "POST /billing/paid": async ({ device, body }) => {
      if (!billing?.settings().enabled) throw new AppError(409, "אין כרגע מנוי לתשלום");
      const v = billing.get(device.phone);
      if (v.status === "exempt") throw new AppError(409, "החשבון שלך פטור מתשלום");
      const { claim, isNew } = billing.addClaim(device.phone, {
        source: "app",
        name: getProfile(device.phone)?.name || "",
        note: String(body.note ?? "").slice(0, 200),
      });
      if (isNew) {
        let sent = false;
        try {
          sent = await notifyPaid(device.phone, claim);
        } catch (err) {
          onError(err);
        }
        if (!sent) throw new AppError(503, "ההודעה למנהל לא נשלחה. נסה שוב בעוד רגע.");
      }
      return { billing: billingState(device.phone), claimId: claim.id };
    },
    "GET /rides": ({ device, query }) => {
      let rides = store.driver(device.phone).rides;
      if (query.get("view") === "mine") rides = rides.filter((r) => r.status !== "new" && !r.removed);
      else {
        // נסיעות חדשות מסדרן או תחנה שנחסמו אחרי שהגיעו יורדות מהרשימה
        const { blockedDispatchers, blockedStations } = readFilters(store.driver(device.phone).filters);
        if (blockedDispatchers.length || blockedStations.length) {
          const only = { blockedDispatchers, blockedStations };
          rides = rides.filter((r) => r.status !== "new" || !rejectReason(only, { text: r.text || "", senderPhone: r.contact || "", senderName: r.dispatcher || "" }));
        }
      }
      return { rides: rides.slice(-100).reverse().map(publicRide) };
    },
    "GET /events": events,
    "GET /log": (args) => log.list(args),
    "POST /log/add": (args) => log.add(args),
    "POST /log/edit": (args) => log.edit(args),
    "POST /log/remove": (args) => log.remove(args),
    "POST /log/since": (args) => log.since(args),
    "GET /groups": groups,
    "GET /telegram": ({ device }) => telegramState(device.phone),
    "GET /telegram/groups": telegramGroups,
    "POST /telegram/guide": sendGuide,
    // ניתוק לא דורש סוד, ולכן גם בלי צ'אטים מחוברים
    "POST /telegram/disconnect": async ({ device }) => {
      if (!telegram) throw new AppError(501, "טלגרם לא זמין בשרת");
      groupCache.delete(device.phone);
      telegramGroupCache.delete(device.phone);
      await telegram.disconnect(device.phone);
      return {};
    },
    "POST /report": report,
    "GET /publish": ({ device }) => viaPublisher(() => publishState(device.phone)),
    "POST /publish/list": ({ device, body }) => viaPublisher((p) => ({ list: p.setList(device.phone, Number(body.no), body.groups, "app") })),
    "POST /publish/list-title": ({ device, body }) => viaPublisher((p) => ({ list: p.setListTitle(device.phone, Number(body.no), body.title) })),
    "POST /publish/start": guarded(({ device, body }) => viaPublisher((p) => ({
      job: p.start(device.phone, { text: String(body.text ?? ""), list: Number(body.list) || 1, customerPhone: body.customerPhone }),
    }))),
    "POST /publish/continue": guarded(({ device, body }) => viaPublisher((p) => ({ job: p.resume(device.phone, String(body.id ?? "")) }))),
    "POST /publish/stop": ({ device, body }) => viaPublisher((p) => ({ job: p.stop(device.phone, String(body.id ?? "")) })),
    "POST /publish/shared-groups": ({ device, body }) => viaPublisher(async (p) => {
      const { groups } = await p.sharedGroups(device.phone, String(body.id ?? ""), Number(body.n));
      return { groups };
    }),
    "POST /publish/taken": ({ device, body }) => viaPublisher((p) => p.sendTaken(device.phone, String(body.id ?? ""))),
    "POST /publish/give": ({ device, body }) => viaPublisher(async (p) => ({ job: await p.give(device.phone, String(body.id ?? ""), Number(body.n)) })),
    "POST /publish/outcome": ({ device, body }) => viaPublisher((p) => ({
      job: p.setOutcome(device.phone, String(body.id ?? ""), Number(body.n), String(body.status ?? "")),
    })),
    // הסרת בקשה (לא רוצה לתת לו), או החזרה שלה: { id, n, on }
    "POST /publish/dismiss": ({ device, body }) => viaPublisher((p) => ({
      job: p.dismiss(device.phone, String(body.id ?? ""), Number(body.n), body.on !== false),
    })),
    "POST /publish/thanks": ({ device, body }) => viaPublisher(async (p) => ({
      job: await p.sendThanks(device.phone, String(body.id ?? ""), Number(body.n), { price: body.price, fee: body.fee }),
    })),
    // מעקב עמלות: מי שילם ומי לא, תזכורת עדינה, סיכום חודשי
    "GET /publish/fees": ({ device }) => viaPublisher((p) => ({ fees: p.feesOf(device.phone) })),
    "POST /publish/fees/paid": ({ device, body }) => viaPublisher((p) => ({ fees: p.markFeePaid(device.phone, String(body.key ?? ""), body.paid !== false, String(body.method ?? "")) })),
    // חובות לפי נהג: רשימה, נהג אחד, סגירת חוב, תזכורת מרוכזת, ויתור
    "GET /publish/debtors": ({ device }) => viaPublisher((p) => ({ debtors: p.debtorsOf(device.phone) })),
    "POST /publish/debtor": ({ device, body }) => viaPublisher((p) => ({ debtor: p.debtorOf(device.phone, String(body.key ?? "")) })),
    "POST /publish/debtor/settle": ({ device, body }) => viaPublisher((p) => p.settleDebtor(device.phone, String(body.key ?? ""), String(body.method ?? ""))),
    "POST /publish/debtor/remind": ({ device, body }) => viaPublisher(async (p) => p.remindDebtor(device.phone, String(body.key ?? ""))),
    "POST /publish/fees/waive": ({ device, body }) => viaPublisher((p) => p.waiveFee(device.phone, String(body.key ?? ""), body.on !== false)),
    "POST /publish/fees/remind": ({ device, body }) => viaPublisher(async (p) => p.remindFee(device.phone, String(body.key ?? ""))),
    "POST /publish/fees/remind-all": ({ device }) => viaPublisher((p) => p.remindAll(device.phone)),
    "POST /publish/fees/auto": ({ device, body }) => viaPublisher((p) => {
      p.setSettings(device.phone, { remindDays: Number(body.days) || 0 });
      return { fees: p.feesOf(device.phone) };
    }),
    // סגירה בלי תשלום ובלי הודעה
    "POST /publish/close": ({ device, body }) => viaPublisher((p) => ({ job: p.close(device.phone, String(body.id ?? "")) })),
    "POST /publish/price": ({ device, body }) => viaPublisher((p) => ({ job: p.setPrice(device.phone, String(body.id ?? ""), body.price) })),
    "POST /publish/republish": guarded(({ device, body }) => viaPublisher((p) => ({ job: p.republish(device.phone, String(body.id ?? "")) }))),
    "POST /publish/edit": ({ device, body }) => viaPublisher((p) => p.edit(device.phone, String(body.id ?? ""), {
      text: body.text === undefined ? undefined : String(body.text),
      customerPhone: body.customerPhone === undefined ? undefined : String(body.customerPhone),
      price: body.price === undefined ? undefined : body.price,
    })),
    "POST /publish/delete": ({ device, body }) => viaPublisher((p) => p.archive(device.phone, String(body.id ?? ""))),
    "POST /publish/settings": ({ device, body }) => viaPublisher((p) => ({
      settings: p.setSettings(device.phone, {
        feeMode: body.feeMode, fee: body.fee, percent: body.percent,
        pay: body.pay && typeof body.pay === "object" ? body.pay : undefined, thanks: body.thanks,
        template: body.template === undefined ? undefined : String(body.template),
        speed: body.speed === undefined ? undefined : String(body.speed),
      }),
      thanksPreview: p.previewThanks(device.phone),
      defaultTemplate: p.defaultTemplate(device.phone),
    })),
    // סדר הקבוצות ברשימה: העליונה מקבלת ראשונה
    "POST /publish/list/move": ({ device, body }) => viaPublisher((p) => ({ list: p.moveGroup(device.phone, Number(body.no), String(body.id ?? ""), body.to) })),
    "POST /publish/list/add": ({ device, body }) => viaPublisher((p) => ({ list: p.addGroups(device.phone, Number(body.no), Array.isArray(body.groups) ? body.groups : []) })),
    "POST /publish/list/remove": ({ device, body }) => viaPublisher((p) => ({ list: p.removeGroup(device.phone, Number(body.no), String(body.id ?? "")) })),
    "POST /publish/list/transfer": ({ device, body }) => viaPublisher((p) => ({ lists: p.transferGroup(device.phone, Number(body.no), String(body.id ?? ""), Number(body.toNo)) })),
    "POST /publish/undo": ({ device, body }) => viaPublisher((p) => p.undo(device.phone, String(body.id ?? ""))),
    // חסימה לקבלת נסיעות מקבוצה (לא עוצר את הפרסום אליה)
    "POST /publish/block": ({ device, body }) => ({ blocked: setGroupBlocked(device.phone, String(body.id ?? ""), body.blocked === true) }),
    "POST /groups/preferred": ({ device, body }) => ({ preferred: setGroupPreferred(device.phone, String(body.id ?? ""), body.on !== false) }),
    "GET /favorites": ({ device }) => ({ favorites: favoritesOf(device.phone) }),
    "POST /favorites": ({ device, body }) => ({ favorites: setFavorite(device.phone, body.phone, body.on !== false, String(body.name ?? "")) }),
    "POST /filters": ({ device, body }) => {
      const data = store.driver(device.phone);
      data.filters = checked(() => parseFilters(body, data.filters));
      store.changed(device.phone);
      store.flush();
      return { filters: data.filters };
    },
    "POST /chat/start": ({ device, body }) => chats.start(device, body),
    "POST /chat": ({ device, body, res }) => chats.handle(device, body, res),
    "POST /rides/claim": async ({ device, body }) => {
      requireActive(device.phone);
      const ride = findRide(device.phone, body.id);
      if (ride.status !== "new") throw new AppError(409, "כבר נשלחה בקשה על הנסיעה הזו");
      if (now() - ride.at >= CLAIM_WINDOW_MS) throw new AppError(410, "הנסיעה ישנה מדי, אי אפשר לבקש אותה");
      // נסיעה עם קישור: הנהג לחץ על הקישור בטלפון. רק מסמנים שביקש, בלי לשלוח כלום
      if (body.viaLink === true) {
        useSource(ride, body.source);
        if (!ride.claimLink && !ride.claimPage) throw new AppError(400, "לנסיעה הזו אין קישור");
        ride.status = "requested";
        ride.requestedAt = now();
        store.changed(device.phone);
        return { ride: publicRide(ride) };
      }
      if (!ride.alertId) throw new AppError(409, "הנסיעה עדיין נקלטת. נסה שוב בעוד רגע.");
      let claimText = readFilters(store.driver(device.phone).filters).claimText;
      if (body.minutes !== undefined) {
        const minutes = Number(body.minutes);
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 120) throw new AppError(400, "מספר הדקות לא תקין");
        claimText = `${claimText} ${minutes}`;
      } else if (body.text !== undefined) {
        claimText = checked(() => cleanClaimText(body.text));
      }
      // נסיעה מאוחדת: האפליקציה שולחת דרך איזה מקור לבקש
      const alertId = ride.also && ride.also.source === body.source ? ride.also.alertId : ride.alertId;
      const result = await claimRide(device.phone, alertId, { privateOnly: body.privateOnly === true, claimText });
      if (!result.success) throw new AppError(409, result.message || "הבקשה לא נשלחה");
      markRequested(device.phone, alertId);
      return { ride: publicRide(ride) };
    },
    "POST /rides/outcome": ({ device, body }) => {
      const ride = findRide(device.phone, body.id);
      if (!OUTCOMES.has(body.status)) throw new AppError(400, "סטטוס לא תקין");
      feeFromBody(body.fee); // בודק לפני ששום שדה משתנה
      const hasPrice = body.price !== undefined && body.price !== null && body.price !== "";
      const price = Number(body.price);
      if (hasPrice && !(price >= 0 && price <= 10000)) throw new AppError(400, "המחיר לא תקין");
      if (hasPrice) ride.price = price;
      applyFee(ride, body.fee);
      if (body.status === "done" && ride.status !== "done") ride.doneAt = now();
      ride.status = body.status;
      // "לא קיבלתי" ומחיקה מהרשימה. נשאר לסטטיסטיקה של מה שנשלח
      if (body.remove === true && body.status === "missed") ride.removed = true;
      if (body.status === "got") ride.removed = false;
      store.changed(device.phone);
      return { ride: publicRide(ride) };
    },
    // עמלת הסדרן ("תותים"): אחרי קיבלתי, וגם אחר כך מהנסיעה. makeDefault = האחוז החדש לכל הנסיעות הבאות
    "POST /rides/fee": ({ device, body }) => {
      const ride = findRide(device.phone, body.id);
      if (ride.status === "new") throw new AppError(409, "עוד לא ביקשת את הנסיעה הזו");
      applyFee(ride, body.fee);
      const data = store.driver(device.phone);
      if (body.makeDefault === true && ride.fee?.pct) data.feePct = ride.fee.pct;
      store.changed(device.phone);
      store.flush();
      return { ride: publicRide(ride), feePct: defaultPct(data.feePct), stats: statsFor(device.phone) };
    },
    "POST /fee/default": ({ device, body }) => {
      const fee = feeFromBody({ pct: body.pct });
      const data = store.driver(device.phone);
      data.feePct = fee.pct;
      store.changed(device.phone);
      store.flush();
      return { feePct: data.feePct };
    },
    "POST /search": async ({ device, body }) => {
      requireActive(device.phone);
      const command = String(body.command ?? "").trim();
      if (!command || command.length > 120) throw new AppError(400, "כתוב מה לחפש");
      const result = await getSearch().apply(device.phone, command);
      if (!result.ok) throw new AppError(400, result.error);
      return { search: result.search };
    },
    "POST /search/add": async ({ device, body }) => {
      requireActive(device.phone);
      const command = String(body.command ?? "").trim();
      if (!command || command.length > 120) throw new AppError(400, "כתוב מה לחפש");
      const current = getSearch().get(device.phone);
      if (current.active && current.searches?.length >= MAX_SEARCHES) {
        throw new AppError(400, `אפשר עד ${MAX_SEARCHES} חיפושים במקביל`);
      }
      const result = await getSearch().apply(device.phone, command, { add: true });
      if (!result.ok) throw new AppError(400, result.error);
      return { search: result.search };
    },
    "POST /search/remove": async ({ device, body }) => {
      const result = await getSearch().remove(device.phone, String(body.id ?? ""));
      if (!result.ok) throw new AppError(404, result.error);
      return { search: result.search };
    },
    // המיקום של הנהג, רק כשיש חיפוש שזז איתו. נשמרת הנקודה האחרונה בלבד
    "POST /location": ({ device, body }) => {
      const [lat, lng, accuracy, ageMs] = [body.lat, body.lng, body.accuracy ?? 0, body.ageMs ?? 0].map(Number);
      if (![lat, lng, accuracy, ageMs].every(Number.isFinite) || ageMs < 0) throw new AppError(400, "המיקום לא תקין");
      const { live, used, search } = getSearch().locate(device.phone, { lat, lng, accuracy, at: now() - ageMs });
      return live ? { live, used, place: search.place, locatedAt: search.locatedAt } : { live: false };
    },
    "POST /search/stop": async ({ device }) => ({ search: (await getSearch().stop(device.phone)).search }),
    "POST /logout": ({ device }) => {
      auth.logout(device.id);
      chats.forget(device.id);
      waiters.get(device.id)?.finish();
      return {};
    },
  };

  // middleware של express, בלי תלות ב-express עצמו
  async function handle(req, res, next) {
    const url = new URL(req.originalUrl || req.url, "http://localhost");
    if (!url.pathname.startsWith("/api/app/")) return next();

    const reply = (status, payload) => {
      if (res.writableEnded || res.destroyed) return;
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify(payload));
    };

    try {
      const key = `${req.method} ${url.pathname.slice("/api/app".length)}`;
      const args = { req, res, query: url.searchParams, body: req.body || {} };
      let route;
      if (Object.hasOwn(publicRoutes, key)) {
        route = publicRoutes[key];
        // req.ip מגיע אחרי trust proxy
        args.ip = req.ip || req.socket?.remoteAddress || "unknown";
      } else {
        args.device = auth.authenticate(req.headers.authorization);
        if (!args.device) throw new AppError(401, "צריך להתחבר מחדש");
        // מגרסה 1.9.2 האפליקציה שולחת את מספר הגרסה שלה. ישנה = בלי
        args.appVersion = /^\d+\.\d+\.\d+$/.test(String(req.headers["x-app-version"] || "")) ? String(req.headers["x-app-version"]) : "";
        appSeen(args.device.phone, args.appVersion);
        if (!Object.hasOwn(privateRoutes, key)) throw new AppError(404, "לא נמצא");
        route = privateRoutes[key];
      }
      reply(200, { ok: true, ...(await route(args)) });
    } catch (err) {
      if (!(err instanceof AppError)) onError(err);
      reply(err instanceof AppError ? err.status : 500, {
        ok: false,
        error: err instanceof AppError ? err.message : "שגיאה בשרת, נסה שוב",
      });
    }
  }

  function shutdown() {
    for (const waiter of [...waiters.values()]) waiter.finish();
    chats.shutdown();
    store.flush();
  }

  function ingestChats(sock, upsert, phone) {
    chats.ingest(sock, upsert, phone);
    detectApproval(upsert, phone);
  }

  // תשובה חדשה בפנייה: האפליקציה הפתוחה מתעדכנת מיד (הבקשה הממתינה חוזרת)
  function supportChanged(rawPhone) {
    const phone = normalizeMobile(rawPhone);
    if (!phone) return;
    for (const waiter of [...waiters.values()]) if (waiter.phone === phone) waiter.finish();
  }

  return { handle, auth, usesApp, addRide, linkAlert, addSource, mergesSources, moveRideGroup, supportChanged, markRequested, requestedRides, setOutcomeByAlert, feeInfoByAlert, setFeeByAlert, setDefaultFee, defaultFeeOf, monthStats, filterRide, dedupeMinutesOf, recentRides, ingestChats, groupMessage, publishEvent, publishChanged, shutdown, weekStats, isWeeklyOff, setWeeklyOff, getStyle, setStyle, styleState, favoritesOf, setFavorite, isFavorite, setGroupBlocked, dispatcherBlocksOf, blocksDispatchers, setDispatcherBlocked, hiddenVehiclesOf, setHiddenVehicles, preferredGroupsOf, setGroupPreferred, blockedGroupsOf: (p) => { const phone = normalizeMobile(p); return phone ? readFilters(store.driver(phone).filters).blockedGroups : []; } };
}

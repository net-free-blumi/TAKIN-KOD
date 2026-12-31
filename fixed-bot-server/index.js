import "./quiet-signal-logs.js";
import { shouldAskDailySearch, shouldAskNoonSearch, isShabbatOrYomTov } from "./work-day.js";
import cron from "node-cron";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { nonRideReason, normalizeText, extractPrice, isSearchCommand, isStopCommand, hasStopWord, extractRequestPhone, parseDriverCommand, processDriverCommand, rideMatches, matchesAnySearch, findPlaces, extractDispatcherContact, buildQuotedRideMessage, noPrivateRequest, privateRequestOnly } from "./matcher.js";
import { createDeduper } from "./dedupe.js";
import { startHeapWatch } from "./heap-watch.js";
import { isCommandDisabled, disabledReplyText } from "./bot-texts.js";
import { startDashboard, recordEvent, recordError, getRecentEvents, getErrorReports } from "./dashboard-api.js";
import { createAdminAiFromEnv } from "./admin-ai.js";
import { createReadOnlyTools } from "./admin-ai-tools.js";
import { createAdminClaude } from "./admin-claude.js";

import "dotenv/config";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STICKER_WEBP_PATH = path.join(__dirname, "assets", "sticker_confused.webp");
const STICKER_LIKE_PATH = path.join(__dirname, "assets", "sticker_like.webp");
const STICKER_STOPPED_PATH = path.join(__dirname, "assets", "sticker_stopped.webp");
const STICKER_SPEED_PATH = path.join(__dirname, "assets", "sticker_speed.webp");
const lastConfusedStickerSent = new Map();

async function sendSticker(sock, jid, stickerPath) {
  try {
    if (fs.existsSync(stickerPath)) {
      const stickerBuf = fs.readFileSync(stickerPath);
      await sock.sendMessage(jid, { 
        sticker: stickerBuf,
        contextInfo: {}
      });
    }
  } catch (err) {
    console.warn("⚠️ שגיאה בשליחת מדבקת וואטסאפ:", err?.message);
  }
}
import {
  extractInteractiveResponse,
  sendCard,
  sendInteractiveTest,
  sendRideAlertInteractive,
  CLAIM_BUTTON_PREFIX,
  CLAIM_PRIVATE_PREFIX,
  BLOCK_DISPATCHER_PREFIX,
  getInteractiveVariant,
  setInteractiveVariant,
  INTERACTIVE_VARIANTS,
  recentInteractive,
} from "./interactive.js";
import * as ui from "./bot-ui.js";
import { 
  loadUsersData,
  getAdminSearchPhone, 
  saveUsersData,
  isUserApproved, 
  isUserAdmin, 
  canReplyToUnapproved, 
  addPendingUser, 
  approveUser, 
  rejectUser, 
  updateUserPhone,
  editUserDetails,
  registerLidMapping,
  isLid,
  cleanPhone,
  plainApprovalJid,
  getDestinationJid,
  getUserSearch,
  setUserSearch,
  stopUserSearch,
  getAllUserSearches,
  resetUserCooldown,
  addOrStageUserSearch,
  confirmPendingSearch,
  cancelPendingSearch,
  removeUserSearchByIndex
} from "./users-manager.js";
import {
  startMainBot,
  getMainBotSock,
  getMainBotStatus,
  requestMainBotPairingCode,
  resetMainBotAuth,
  connectDriverSession,
  requestDriverPairingCode,
  getActivePairingCode,
  ilTime,
  disconnectDriverSession,
  resetDriverAuth,
  getAllSessionsSummary,
  getHealthConnections,
  setMainSocketHook,
  getDriverConnHistory,
  getDriverStorage,
  getConnectionHealth,
  initSavedDriverSessions,
  isDriverSessionConnected,
  getDriverLinkState,
  purgeAllDriverSessions,
  ensureDriverSessionForQr,
  getDriverSession,
  ensureDriverActive,
  takeDriverRawGroupCount,
  restartDriverSocket,
  cleanOldSenderKeyFiles,
  startMainBotQr,
  cancelMainBotPairing,
  cancelDriverPairing,
  shutdownAllSockets,
  startConnectionWatchdog,
  setDriverLabelHandler,
} from "./session-manager.js";
import {
  detectNeighborhood,
  calculateDistanceKm,
  generateWazeUrl,
  BEIT_SHEMESH_ZONES,
  parseRideRoute,
  extractDispatcherPhone,
} from "./geo-helper.js";
import {
  requestTelegramCode,
  verifyTelegramCode,
  disconnectTelegram,
  getTelegramStatus,
  getAllTelegramStatuses,
  initSavedTelegramSessions,
  setTelegramSystemCallbacks,
  claimTelegramRide,
  sendTelegramBotStart,
  sendTelegramBotText,
  pressTelegramBotButton,
  markTelegramBotRead,
  hasPendingTelegramVerification,
  sendRideAlertToTelegram,
  getTelegramDialogs,
  telegramGroupKey,
  isBotAlertGroupTitle,
} from "./telegram-manager.js";
import { startTelegramBot, getBotLinkStatus, getTelegramBotInfo, sendTextViaBot } from "./telegram-bot.js";
import { runBroadcast, runStatus } from "./broadcast-media.js";
import { claimLinkOf, claimPageOf, describeRoute, oldAppOpens } from "./driver-app-route.js";
import { createLiveWatch, parseNearCommand, lastLocation, rememberLocation } from "./near-search.js";
import { CONFIRM_RE } from "./driver-app-secure.js";
import { waButtons } from "./driver-app-chats.js";
import { createDriverApp } from "./driver-app.js";
import { withDemoAccount } from "./driver-app-demo.js";
import { normalizeMobile } from "./driver-app-auth.js";
import { looksLikeStation, parseVehicleCommand, sameStation, VEHICLE_LABELS } from "./driver-app-filters.js";
import { SPEEDS as PUBLISH_SPEEDS } from "./ride-publisher.js";
import { createRidePublisher, PublishError, splitCustomerPhone, quotedIdOf, looksLikePayment, listNoForLetter, LIMITS as PUBLISH_LIMITS } from "./ride-publisher.js";
import { createBilling, BillingError, normalizePhone as billingPhone, localPhone as billingLocal, METHODS as PAY_METHOD_LABELS } from "./billing.js";
import { buildWeeklySummaryText, weekDays } from "./weekly-summary.js";
import { weeklyAdminStats, weeklyAdminText } from "./weekly-admin-summary.js";
import { parseFeeInput } from "./ride-fee.js";
import { createSupport, SupportError } from "./support-tickets.js";
import { createUsageLog } from "./usage-log.js";
import { createHealthMonitor } from "./health-monitor.js";
import { createStatusTracker, MAX_AUDIENCE } from "./status-tracker.js";
import { buildRideAlertText, buildPostText, createRideCounter, ALERT_FIELDS, POST_FIELDS } from "./ride-alert-text.js";

const DEBUG_FILTER = true;
// ברירת מחדל. כל נהג יכול לבחור לעצמו באפליקציה (dedupeMinutes)
const DEDUPE_MINUTES = 5;
const NOTIFY_ON_RESET = false;

// קבוצת וואטסאפ ייעודית לתיקוני באגים ונסיעות לא רלוונטיות
// צ'אט AI למנהל (שלב 1: קריאה בלבד). כבוי כל עוד אין ANTHROPIC_API_KEY ו-ADMIN_AI_JIDS ב-.env
const adminAi = createAdminAiFromEnv({
  statePath: path.join(__dirname, "admin-ai-state.json"),
  tools: createReadOnlyTools({
    getSessionsSummary: () => getAllSessionsSummary(),
    getConnectionHealth: () => getConnectionHealth(),
    getEvents: () => getRecentEvents(),
    getErrors: () => getErrorReports(),
    loadUsers: () => loadUsersData(),
  }),
});

export const BUG_REPORT_GROUP_JID = "120363402521442927@g.us";

// מצב חכם: Claude Code על המנוי של המנהל (בלי מפתח API), בפרטי ובקבוצת התיקונים. כבוי כל עוד אין CLAUDE_CODE_OAUTH_TOKEN ב-.env
const adminClaude = createAdminClaude({ botDir: __dirname, groupJid: BUG_REPORT_GROUP_JID });
adminClaude.startReminders(() => getMainBotSock());

// מספר שכבר במערכת: מנהל, נהג מאושר או ממתין לאישור
function isRegisteredPhone(raw) {
  const phone = cleanPhone(raw);
  if (!phone) return false;
  if (isUserAdmin(phone) || isUserApproved(phone)) return true;
  const data = loadUsersData();
  return (data.pendingUsers || []).some((u) => cleanPhone(u.phone) === phone);
}

startHeapWatch(); // אבחון זמני לקריסת הזיכרון של 31.12, נעצר לבד אחרי 20 דקות
const groupMetadataCache = new Map();
const GROUP_METADATA_FILE = new URL("./group-metadata.json", import.meta.url);

// שחזור שמות ומטא-דאטה של כל קבוצות הוואטסאפ מהדיסק (מונע "קבוצת נסיעות" בעליית שרת)
try {
  if (fs.existsSync(GROUP_METADATA_FILE)) {
    const raw = fs.readFileSync(GROUP_METADATA_FILE, "utf8");
    const saved = JSON.parse(raw);
    for (const [jid, data] of Object.entries(saved || {})) {
      if (data && (data.subject || data.name)) {
        groupMetadataCache.set(jid, data);
      }
    }
    console.log(`📦 שוחזרו ${groupMetadataCache.size} שמות קבוצות מ-group-metadata.json`);
  }
} catch (e) {
  console.log("ℹ️ טעינת group-metadata.json דולגה:", e.message);
}

let groupMetaTimer = null;
function persistGroupMetadataSoon() {
  if (groupMetaTimer) return;
  groupMetaTimer = setTimeout(() => {
    groupMetaTimer = null;
    try {
      const obj = {};
      for (const [jid, data] of groupMetadataCache.entries()) {
        if (data && (data.subject || data.name)) {
          obj[jid] = { subject: data.subject || data.name, participants: data.participants || [] };
        }
      }
      fs.writeFileSync(GROUP_METADATA_FILE, JSON.stringify(obj, null, 2), "utf8");
    } catch (e) {}
  }, 10000);
}

const recentUnlinkedPrompts = new Map(); // senderPhone -> timestamp (צינון הודעות קישור)
const recentStatusChecks = new Map();

// מטמון התראות שנשלחו למעקב אחרי דיסלייקים (👍 / 👎)
// מפתח: ID הודעת הבוט שנשלחה אל הנהג
export const sentAlertsCache = new Map();
const ALERTS_CACHE_FILE = new URL("./alerts-cache.json", import.meta.url);
const ALERTS_CACHE_MAX = 500;

// המטמון נשמר לדיסק כדי שדיסלייק על הודעה יעבוד גם אחרי הפעלה מחדש של השרת
try {
  if (fs.existsSync(ALERTS_CACHE_FILE)) {
    const saved = JSON.parse(fs.readFileSync(ALERTS_CACHE_FILE, "utf8"));
    for (const [id, info] of Object.entries(saved || {})) sentAlertsCache.set(id, info);
  }
} catch (e) {
  console.error("שגיאה בקריאת alerts-cache.json:", e.message);
}

let alertsCacheTimer = null;
function persistAlertsCacheNow() {
  clearTimeout(alertsCacheTimer);
  alertsCacheTimer = null;
  try {
    const keys = Array.from(sentAlertsCache.keys()).slice(-ALERTS_CACHE_MAX);
    const obj = {};
    for (const k of keys) obj[k] = sentAlertsCache.get(k);
    fs.writeFileSync(ALERTS_CACHE_FILE, JSON.stringify(obj), "utf8");
  } catch (e) {
    console.error("שגיאה בשמירת alerts-cache.json:", e.message);
  }
}

function persistAlertsCacheSoon() {
  if (alertsCacheTimer) return;
  alertsCacheTimer = setTimeout(persistAlertsCacheNow, 10000);
}

// ==========================================
// נעילת תפיסה - משותפת לכפתור, להקלדה ולאתר
// beginClaim רץ סינכרונית לפני ה-await הראשון, ולכן שתי לחיצות במקביל לא יכולות לעבור שתיהן.
// רק הצלחה נשמרת (גם להפעלה מחדש). כשל משחרר ומאפשר ניסיון חוזר.
// ==========================================
const claimsInFlight = new Set();
const PRIVATE_CLAIM_WORDS = new Set(["ת לפרטי", "ת בפרטי", "תן לפרטי", "תן בפרטי"]);
// נסיעה מאוחדת (טלגרם + וואטסאפ): שתי הדרכים חולקות נעילה אחת, כדי שלא תצא בקשה כפולה
const claimKey = (info, phone) => `${info.twinOf || info.msgId}|${cleanPhone(phone)}`;

// מחזיר הודעה אם אסור לשלוח שוב, או null אם הנעילה נתפסה
function beginClaim(info, phone) {
  const first = (info.twinOf && sentAlertsCache.get(info.twinOf)) || info;
  if ([info, first].some((i) => i.claimed && cleanPhone(i.claimedBy) === cleanPhone(phone))) {
    return "✋ בקשת התפיסה על הנסיעה הזו כבר נשלחה, לא שלחתי שוב.";
  }
  const key = claimKey(info, phone);
  if (claimsInFlight.has(key)) return "⏳ הבקשה על הנסיעה הזו כבר בשליחה.";
  claimsInFlight.add(key);
  return null;
}

function markClaimed(info, phone) {
  info.claimed = true;
  info.claimedBy = cleanPhone(phone);
  info.claimedAt = Date.now();
  const twin = sentAlertsCache.get(info.twinOf || twinAlertId(info.msgId));
  if (twin) Object.assign(twin, { claimed: true, claimedBy: info.claimedBy });
  driverApp.markRequested(info.claimedBy, info.msgId);
  persistAlertsCacheNow();
}

// קצר: וואטסאפ חותך מזהה של כפתור ל-50 תווים, והמזהה של ההתראה עצמה הוא 40
const twinAlertId = (alertId) => `2-${alertId}`;

// הנסיעה האחרונה שהנהג ביקש, לתשובה "קיבלתי" שהוקלדה בלי כפתור
function latestClaimedAlertId(phone) {
  const clean = cleanPhone(phone);
  let best = null;
  for (const info of sentAlertsCache.values()) {
    if (info?.claimedBy === clean && (!best || (info.claimedAt || 0) > (best.claimedAt || 0))) best = info;
  }
  return best?.msgId || null;
}

function endClaim(info, phone) {
  claimsInFlight.delete(claimKey(info, phone));
}

// מיקומי נהגים לשירות מרחק ורדאר בזמן אמת
const driverLocations = new Map();

export function getDriverLocation(phone) {
  const clean = cleanPhone(phone);
  if (driverLocations.has(clean)) return driverLocations.get(clean);
  const def = BEIT_SHEMESH_ZONES['רמה ד'];
  return {
    lat: def.lat,
    lng: def.lng,
    label: "רמת בית שמש ד'",
  };
}

export function setDriverLocation(phone, loc) {
  const clean = cleanPhone(phone);
  if (!clean) return;
  driverLocations.set(clean, loc);
}

// קבלת נסיעות אחרונות עבור רדאר הנסיעות החי באתר (נסיעות עד 25 דקות בלבד!)
export function getLiveRides(driverPhone = null) {
  const clean = driverPhone ? cleanPhone(driverPhone) : null;
  const list = [];
  const entries = Array.from(sentAlertsCache.entries()).reverse();
  const now = Date.now();
  const MAX_RADAR_AGE_MS = 25 * 60 * 1000; // 25 דקות מקסימום לרדאר חי

  for (const [id, info] of entries) {
    if (info.twinOf) continue; // המקור השני של נסיעה שכבר ברשימה
    if (clean && info.driverPhone && cleanPhone(info.driverPhone) !== clean) {
      continue;
    }

    // סינון קריטי: נסיעה ישנה מ-25 דקות (למשל מאתמול או לפני 15 שעות) אינה רלוונטית עוד לרדאר
    const rideAge = now - (info.sentAt || 0);
    if (rideAge > MAX_RADAR_AGE_MS) {
      continue;
    }

    const text = info.rideData?.cleanedText || info.rawText || "";
    const parsed = parseRideRoute(text, info.senderPhone);
    // מסלול, מחיר וניווט מאותו זיהוי מקומות של ההתאמה. parseRideRoute ממציא מוצא וקורא שעה כמחיר
    const checkedRoute = describeRoute(text);

    // חילוץ סדרן מדויק (אם היה 0 או לא תקין, נחלץ מהטקסט)
    let dispatcherPhone = parsed.dispatcherPhone || info.senderPhone;
    if (!dispatcherPhone || dispatcherPhone === "0" || dispatcherPhone === "לא צוין") {
      dispatcherPhone = extractDispatcherPhone(text) || null;
    }

    list.push({
      id,
      timestamp: info.sentAt || Date.now(),
      timeFormatted: new Date(info.sentAt || Date.now()).toLocaleTimeString("he-IL", {
        timeZone: "Asia/Jerusalem",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }),
      rawText: info.rawText || text,
      cleanedText: text,
      origin: checkedRoute.pickupCity,
      originText: checkedRoute.pickupPhrase,
      originNeighborhood: checkedRoute.pickupCity,
      originCoords: checkedRoute.pickup,
      destination: checkedRoute.dropPhrase,
      destinationText: checkedRoute.dropPhrase,
      destNeighborhood: checkedRoute.dropCity,
      destinationNeighborhood: checkedRoute.dropCity,
      destinationCoords: null,
      isInternal: parsed.isInternal,
      price: checkedRoute.price,
      routeChecked: true,
      groupName: info.groupName || "קבוצת נסיעות",
      groupJid: info.groupJid || null,
      dispatcherName: info.senderName || "סדרן",
      dispatcherPhone: dispatcherPhone || "",
      wazeUrl: checkedRoute.waze,
      isDriveBot: Boolean(parsed.isDriveBot),
      drivebotUrl: parsed.drivebotUrl || null,
      drivebotCommand: parsed.drivebotCommand || null,
      isTelegram: Boolean(info.isTelegram),
      telegramUrl: info.telegramUrl || null,
      telegramChatId: info.telegramChatId || null,
      telegramMsgId: info.telegramMsgId || null,
      hasInlineButtons: Boolean(info.hasInlineButtons),
      buttonsList: info.buttonsList || info.rideData?.buttonsList || [],
      claimUrl: (info.buttonsList || info.rideData?.buttonsList || []).find(b => b.url)?.url || info.telegramUrl || null,
      claimed: Boolean(info.claimed),
      claimedBy: info.claimedBy || null,
      claimedAt: info.claimedAt || null,
    });

    if (list.length >= 60) break;
  }

  return list;
}

// תפיסת נסיעה מהירה מהאתר ("תן")
export async function claimRideFromWeb(rideId, driverPhone, claimText = "תן", { privateOnly = false } = {}) {
  const targetAlertInfo = sentAlertsCache.get(rideId);
  if (!targetAlertInfo) {
    throw new Error("נסיעה זו לא נמצאה במאגר או שפג תוקפה");
  }

  const phone = driverPhone ? cleanPhone(driverPhone) : cleanPhone(targetAlertInfo.driverPhone);

  const blocked = beginClaim(targetAlertInfo, phone);
  if (blocked) return { success: false, duplicate: true, message: blocked };
  try {
    const result = await performWebClaim(targetAlertInfo, phone, claimText, privateOnly);
    if (result.success) markClaimed(targetAlertInfo, phone);
    // נסיעת טלגרם שנתפסה מהאפליקציה: אותו אישור בבוט כמו בוואטסאפ ("בקשת הנסיעה נשלחה" עם קיבלתי / לא קיבלתי)
    if (result.success && targetAlertInfo.isTelegram) {
      const sock = getMainBotSock();
      const jid = getDestinationJid(phone);
      if (sock && jid) {
        const text = `✋ *בקשת הנסיעה נשלחה בטלגרם. בהצלחה!*\n\n📍 *קבוצה:* ${targetAlertInfo.groupName || "טלגרם"}\n👤 *סדרן:* ${targetAlertInfo.senderName || "סדרן"}`;
        sendCard(sock, jid, ui.claimSentCard(text, targetAlertInfo.msgId)).catch(() => {});
      }
    }
    return result;
  } finally {
    endClaim(targetAlertInfo, phone);
  }
}

const isTelegramStart = (url) => /^(?:https?:\/\/)?t\.me\/[A-Za-z0-9_]{3,64}bot\?start=[A-Za-z0-9_-]{1,64}/i.test(String(url || ""));

// נסיעה שתופסים רק דרך קישור או כפתור של בוט.
// claimVia "server": השרת לוחץ בעצמו (כפתור Inline בטלגרם, או קישור וואטסאפ של דרייבוט).
// claimVia "phone": האפליקציה פותחת את הקישור בטלפון (קישור בטקסט של הודעת טלגרם, שהשרת לא יכול ללחוץ עליו)
function claimByLinkOf(data, text) {
  const raw = data.rawText || text;
  const list = (Array.isArray(data.buttonsList) ? data.buttonsList : []).filter((b) => b?.url);
  const claimWord = (b) => /בקש|נסיעה|תפוס|קח|אישור|לחצ/i.test(b.text || "");
  // כפתור Inline: השרת לוחץ עליו (claimTelegramRide). קישור בטקסט: רק אם כתוב שזה לבקשת הנסיעה
  const button = list.find((b) => !b.inText && claimWord(b)) || list.find((b) => !b.inText);
  const inText = list.find((b) => b.inText && claimWord(b));
  let url = null;
  let via = "phone";
  if (data.isTelegram && button) [url, via] = [button.url, "server"];
  // קישור לבוט טלגרם (t.me/<בוט>?start=): השרת שולח /start מהטלגרם של הנהג, והשיחה עם הבוט נפתחת בצ'אטים באפליקציה
  else if ((url = claimLinkOf(raw))) via = data.isTelegram && !isTelegramStart(url) ? "phone" : "server";
  else if (data.isTelegram && inText) [url, via] = [inText.url, isTelegramStart(inText.url) ? "server" : "phone"];
  else url = claimPageOf(raw);
  // כפתור Inline בלי קישור (callback): השרת לוחץ עליו. אם לא הצליח, האפליקציה פותחת את ההודעה בטלגרם
  const callback = data.isTelegram && !url && (Array.isArray(data.buttonsList) ? data.buttonsList : []).some((b) => b?.hasCallback && !b.url);
  if (callback && data.telegramUrl) return { claimLink: null, claimPage: data.telegramUrl, claimVia: "server" };
  if (!url) return { claimLink: null, claimPage: null };
  // claimLink רק לקישור שגם אפליקציה ישנה פותחת. דף אחר (תחנה, אתר) ב-claimPage, שאפליקציה ישנה מתעלמת ממנו
  return oldAppOpens(url) ? { claimLink: url, claimPage: null, claimVia: via } : { claimLink: null, claimPage: url, claimVia: via };
}

// ==========================================
// יעדי התפיסה - נקבעים כאן בלבד (כפתור, הקלדה ואתר)
// 1. "לבקש פה" + מספר -> רק למספר הזה
// 2. דרייבוט -> רק הקוד לבוט של דרייבוט
// 3. ת לפרטי -> רק לסדרן בפרטי, לעולם לא לקבוצה (גם אם אין יעד פרטי)
// 4. ת רגיל -> קבוצה + סדרן
// ==========================================
async function sendWhatsAppClaim(info, phone, { claimText = "תן", privateOnly = false } = {}) {
  const session = getDriverSession(phone);
  const sock = session?.status === "connected" ? session.sock : null;
  const rawText = info.rawText || info.rideData?.rawText || "";
  const route = parseRideRoute(rawText, info.senderPhone);
  const requestPhone = extractRequestPhone(rawText);
  const isDriveBot = !info.isTelegram && (requestPhone
    ? route.isDriveBot && route.drivebotPhone === requestPhone
    : route.isDriveBot || /דרייבוט/i.test(info.groupName || ""));

  const result = {
    connected: Boolean(sock),
    isDriveBot,
    requestPhone: isDriveBot ? null : requestPhone,
    route,
    commandText: isDriveBot ? route.drivebotCommand || claimText : claimText,
    sentInGroup: false,
    sentDirect: false,
    sentToDriveBot: false,
    sentDirectPhones: [],
    sent: false,
  };
  if (!sock) return result;

  if (isDriveBot) {
    // יש קישור וואטסאפ: שולחים בדיוק את הטקסט שבקישור. אין, ויש רק קישור טלגרם (t.me/<bot>?start=...):
    // שולחים בטלגרם של הנהג בדיוק את מה שהקישור שולח (/start ...). לא ממציאים פקודה
    // הפרמטר של start בטלגרם הוא רק אותיות באנגלית, ספרות, _ ו-- (עד 64). כך סימני הדגשה או פיסוק שנדבקו לקישור בהודעה לא נשלחים לבוט
    const tg = /(?:https?:\/\/)?t\.me\/([A-Za-z0-9_]+bot)\?start=([A-Za-z0-9_-]{1,64})/i.exec(rawText);
    if (!route.drivebotCommand && tg) {
      result.drivebotUrl = `https://t.me/${tg[1]}?start=${tg[2]}`;
      const r = await sendTelegramBotStart(phone, tg[1], tg[2]).catch(() => ({ ok: false }));
      if (r?.ok) {
        result.sentToDriveBot = result.sent = true;
        result.commandText = `/start ${tg[2]} (בטלגרם שלך, כמו לחיצה על הקישור)`;
      } else {
        result.linkOnly = true;
      }
      return result;
    }
    const target = route.drivebotPhone || "972552732722";
    try {
      await sock.sendMessage(`${target}@s.whatsapp.net`, { text: result.commandText });
      result.sentToDriveBot = result.sentDirect = result.sent = true;
      result.sentDirectPhones.push(target);
    } catch (err) {
      console.error("שגיאה בשליחת תפיסה לבוט דרייבוט:", err.message);
    }
    return result;
  }

  let text = claimText;
  let quote = buildQuotedRideMessage(info);
  if (info.isTelegram) {
    // אין הודעת וואטסאפ לצטט, ולכן הנסיעה מצוטטת בגוף ההודעה
    quote = undefined;
    const ride = String(info.rideData?.cleanedText || rawText).slice(0, 600).trim();
    text = `${claimText}\n\n${ride.split("\n").map((line) => `> ${line}`).join("\n")}`;
  }

  const targets = new Map(); // jid -> איך להציג בתשובה לנהג
  const addPhone = (value) => {
    const p = cleanPhone(value);
    if (!p || p.length < 9 || isLid(p) || (privateOnly && p === cleanPhone(phone))) return;
    targets.set(`${p}@s.whatsapp.net`, p);
  };

  if (requestPhone) {
    targets.set(`${requestPhone}@s.whatsapp.net`, requestPhone);
  } else {
    const senderName = info.senderName || info.rideData?.senderName || "";
    // "לא לבקש באישי" (בהודעה או בשם של הסדרן בוואטסאפ): רק תגובה בקבוצה, בלי פנייה בפרטי
    result.groupOnly = !privateOnly && Boolean(info.groupJid) && noPrivateRequest(rawText, senderName);
    // "לאישי" / "באישי" / "רק בפרטי": רק בפרטי, בלי תגובה בקבוצה
    const askedPrivate = !privateOnly && !result.groupOnly && Boolean(info.groupJid) && privateRequestOnly(rawText, senderName);
    if (!result.groupOnly) {
      addPhone(info.senderPhone);
      addPhone(extractDispatcherContact(info));
    }
    // סדרן עם מספר מוסתר: אפשר לפנות אליו בפרטי דרך ה-LID
    if ((privateOnly || askedPrivate) && !targets.size && String(info.senderJid || "").endsWith("@lid")) {
      targets.set(info.senderJid, "סדרן עם מספר מוסתר");
    }
    // ביקש בפרטי אבל אין לנו לאן לפנות בפרטי: עדיף בקבוצה מאשר לפספס את הנסיעה
    result.privateRequested = askedPrivate && targets.size > 0;
    if (!privateOnly && !result.privateRequested && info.groupJid) {
      result.sentInGroup = await sendRideClaimReply(sock, info.groupJid, text, quote);
    }
  }

  for (const [jid, label] of targets) {
    if (await sendRideClaimReply(sock, jid, text, quote)) {
      result.sentDirect = true;
      result.sentDirectPhones.push(label);
    }
  }
  // ביקש בפרטי והשליחה בפרטי נכשלה: בקבוצה, כדי לא לפספס
  if (result.privateRequested && !result.sentDirect && info.groupJid) {
    result.sentInGroup = await sendRideClaimReply(sock, info.groupJid, text, quote);
  }
  result.sent = result.sentInGroup || result.sentDirect;
  if (result.sent) {
    try {
      usage.claim(cleanPhone(phone));
    } catch (e) {}
  }
  return result;
}

// "תן" בקבוצת טלגרם: כמו בוואטסאפ, גם בפרטי למי ששלח. "לא לבקש באישי" = רק בקבוצה,
// "רק בפרטי" = קודם בפרטי (ובקבוצה רק אם הפרטי לא עבר)
function telegramClaimOptions(info, claimText = "תן") {
  const raw = info.rawText || info.rideData?.rawText || "";
  const sender = info.senderName || info.rideData?.senderName || "";
  const groupOnly = noPrivateRequest(raw, sender);
  return { claimText: claimText || "תן", groupOnly, privateFirst: !groupOnly && privateRequestOnly(raw, sender) };
}

// בטלגרם פועלים דרך הקבוצה / הכפתור, אלא אם ביקשו פרטי או שרשום מספר לבקשה
function claimsThroughTelegram(info, privateOnly = false) {
  return Boolean(info.isTelegram) && !privateOnly && !extractRequestPhone(info.rawText || info.rideData?.rawText || "");
}

async function performWebClaim(targetAlertInfo, phone, claimText, privateOnly = false) {
  // תפיסת נסיעת טלגרם
  if (claimsThroughTelegram(targetAlertInfo, privateOnly)) {
    const tgResult = await claimTelegramRide(phone, targetAlertInfo, telegramClaimOptions(targetAlertInfo, claimText));
    return {
      success: Boolean(tgResult.ok),
      sentInGroup: tgResult.action === "replied" && tgResult.sentGroup !== false,
      sentDirect: Boolean(tgResult.sentPrivate),
      sentToDriveBot: false,
      isDriveBot: false,
      isTelegram: true,
      message: tgResult.message || tgResult.reason,
      telegramUrl: targetAlertInfo.telegramUrl,
    };
  }

  // האתר שולח את קוד דרייבוט כטקסט התפיסה. הוא תקף רק כשהיעד הוא דרייבוט.
  const rawText = targetAlertInfo.rawText || targetAlertInfo.rideData?.rawText || "";
  const webText = extractRequestPhone(rawText) ? "תן" : claimText;
  const claimResult = await sendWhatsAppClaim(targetAlertInfo, phone, { claimText: webText, privateOnly });
  const { sent, isDriveBot, requestPhone, route: parsedRoute, sentInGroup, sentDirect, sentToDriveBot, sentDirectPhones } = claimResult;
  let message = "";
  if (claimResult.linkOnly) {
    message = `לנסיעה הזו יש רק קישור טלגרם של דרייבוט, והטלגרם שלך לא מחובר. לתפיסה לחץ על הקישור: ${claimResult.drivebotUrl}`;
  } else if (!sent) {
    message = "הבקשה לא נשלחה. אפשר לנסות שוב או לפנות לסדרן.";
  } else if (isDriveBot) {
    message = `נשלחה פקודת תפיסה ישירות לבוט דרייבוט (${parsedRoute.drivebotCommand || 'ת'})! לא נשלח תן לקבוצה כנדרש.`;
  } else if (requestPhone) {
    message = `הבקשה נשלחה רק ל-${formatIsraeliPhone(requestPhone)}, כמו שכתוב בנסיעה. לא נשלח לקבוצה.`;
  } else {
    message = `הנסיעה נתפסה בהצלחה! נשלח "${claimText}" ${sentInGroup ? 'בקבוצה' : ''} ${sentDirect ? 'ולסדרן' : ''}`;
  }

  return {
    success: sent,
    sentInGroup,
    sentDirect,
    sentToDriveBot,
    isDriveBot,
    drivebotUrl: parsedRoute.drivebotUrl || null,
    drivebotCommand: parsedRoute.drivebotCommand || null,
    sentDirectPhones,
    dispatcherPhone: targetAlertInfo.senderPhone,
    groupName: targetAlertInfo.groupName,
    message,
  };
}


// יצירת נסיעת בדיקה עבור הדגמה מהירה של הרדאר
export function simulateLiveRide(simulated = {}) {
  const id = `sim-${Date.now()}`;
  const text = simulated.rawText || simulated.cleanedText || "פנימי שמש\nזכריה הנביא לד\n150 שח מידי";
  const detected = detectNeighborhood(text);
  const coords = detected?.coords || BEIT_SHEMESH_ZONES['רמה ג'];

  const rideObj = {
    id,
    timestamp: Date.now(),
    timeFormatted: new Date().toLocaleTimeString("he-IL", { timeZone: "Asia/Jerusalem" }),
    rawText: text,
    cleanedText: text,
    origin: "בית שמש",
    originNeighborhood: "רמה ד",
    originCoords: BEIT_SHEMESH_ZONES['רמה ד'],
    destination: detected?.matchedStreet || "זכריה הנביא",
    destinationNeighborhood: detected?.zoneKey || "רמה ג",
    destinationCoords: coords,
    price: simulated.price || 150,
    groupName: simulated.groupName || "👥 נסיעות בית שמש פנימי",
    groupJid: "120363000000000000@g.us",
    dispatcherName: simulated.dispatcherName || "יוסי סדרן",
    dispatcherPhone: simulated.dispatcherPhone || "0528101833",
    wazeUrl: generateWazeUrl(detected?.matchedStreet || "זכריה הנביא", "בית שמש", coords),
    claimed: false,
  };

  sentAlertsCache.set(id, {
    msgId: id,
    rawText: text,
    rideData: { cleanedText: text, rawText: text },
    driverPhone: simulated.driverPhone || "972515157166",
    groupName: rideObj.groupName,
    groupJid: rideObj.groupJid,
    senderName: rideObj.dispatcherName,
    senderPhone: rideObj.dispatcherPhone,
    sentAt: Date.now(),
  });

  return rideObj;
}

const deduper = createDeduper(findPlaces, {
  windowMs: DEDUPE_MINUTES * 60 * 1000,
  // הנהג כיבה את האיחוד: טלגרם ווואטסאפ לא נבדקים זה מול זה
  mergeFor: (scope) => driverApp.mergesSources(scope),
  windowFor: (scope) => {
    const minutes = driverApp.dedupeMinutesOf(String(scope || "").replace(/^tg_/, ""));
    return minutes ? minutes * 60 * 1000 : null;
  },
});

// הודעת דרייבוט עם כמה נסיעות: מפצלים לפי קווי ההפרדה (━━━), בלי בלוק הפרסומת שבסוף.
// הודעה רגילה (בלי דרייבוט או עם נסיעה אחת) חוזרת כמו שהיא
const PROMO_BLOCK_RE = /התחברו\s+(?:עכשיו|כבר)|הטלגרם האדום|הוואטסאפ האדום|קבוצת כל הנסיעות|drivebot\.co\.il/i;
export function splitDriveBotRides(text) {
  const s = String(text || "");
  if (!/prod_drivebot|wa\.me\/\d+\?text=|drivebot/i.test(s)) return [s];
  const parts = s.split(/\n\s*━{6,}\s*(?=\n|$)/).map((p) => p.trim()).filter(Boolean);
  const rides = parts.filter((p) => !PROMO_BLOCK_RE.test(p) && /\d{2,}/.test(p)).slice(0, 12);
  return rides.length > 1 ? rides : [s];
}

// ניקוי ספאם, פרסומות דרייבוט, טלגרם אדום וקווים מפרידים
function cleanSpamFromRide(rawText) {
  let s = String(rawText || "");
  
  // 1. חיתוך לאחר קו מפריד
  const sep = s.indexOf("━━━━━━━━━━━━━━");
  if (sep !== -1) {
    s = s.slice(0, sep).trim();
  }
  const altSep = s.indexOf("───────────────");
  if (altSep !== -1 && altSep > 40) {
    s = s.slice(0, altSep).trim();
  }

  // 2. הסרת הודעות דרייבוט, כותרות ערוצים וקישורים פרסומיים
  s = s.replace(/^(?:קבוצת\s+)?כל הנסיעות\s*\n?/gi, "");
  s = s.replace(/^(?:ערוץ\s+)?ריידרבוט\s*\n?/gi, "");
  s = s.replace(/⚠️\s*\|\s*חשוב:[\s\S]*$/gi, "");
  s = s.replace(/🔴\s*\|\s*(?:הטלגרם האדום|הוואטסאפ האדום|קבוצת כל הנסיעות)[^\n]*(\nhttps?:\/\/[^\s]+)?/gi, "");
  s = s.replace(/(?:https?:\/\/)?(?:www\.)?drivebot\.co\.il[^\s]*/gi, "");
  s = s.replace(/הבוט בוואטסאפ ייסגר לחלוטין בימים הקרובים[^\n]*/gi, "");

  // 3. ניקוי שורות ריקות מיותרות בסוף
  return s.split("\n").map(l => l.trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// זיהוי הודעות שברור שאינן נסיעה: פרסומות, הזמנות לקבוצות, קישורי רכישה, הודעות מערכת והודעות ארוכות במיוחד
function detectNonRide(cleaned) {
  const t = String(cleaned || "");
  if (t.length > 700) return "הודעה ארוכה מדי - לא נסיעה";
  if (/chat\.whatsapp\.com\//i.test(t)) return "קישור הזמנה לקבוצה - לא נסיעה";
  if (/aliexpress|amazon\.|amzn\.to|s\.click\.|temu\.|shein\./i.test(t)) return "פרסומת / קישור רכישה - לא נסיעה";
  if (/(?:הצטרף\/ה לקבוצה|נוצרה על ידי|עזב\/ה את הקבוצה|שינה\/ה את נושא|הוסר\/ה מהקבוצה)/.test(t)) return "הודעת מערכת וואטסאפ - לא נסיעה";
  // חדשות, תאונות, מודעות דירה ועבודה, שאלות ושיחה (matcher.js, נבדק מול אלפי הודעות אמיתיות)
  return nonRideReason(t);
}

// איפוס יומי ב-2:00 בלילה
cron.schedule("0 2 * * *", async () => {
  const adminClean = cleanPhone(loadUsersData().adminPhone);
  const searches = getAllUserSearches();
  const mainSock = getMainBotSock();

  for (const [phone, st] of Object.entries(searches)) {
    if (!st?.active) continue;
    const wasActive = st.displayText;
    stopUserSearch(phone);

    // מספר המנהל משמש לניהול בלבד - אליו לא שולחים; לכל נהג אחר עם חיפוש פעיל נשלחת הודעה
    if (cleanPhone(phone) === adminClean || !mainSock) continue;
    try {
      await sendCard(mainSock, getDestinationJid(phone), ui.nightlyStopCard(wasActive));
    } catch (e) {
      console.error(`שגיאה בשליחת הודעת ניתוק לילי ל-${phone}:`, e.message);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }

  const users = loadUsersData();
  for (const u of users.approvedUsers || []) {
    stopUserSearch(u.phone);
  }
  deduper.clear();
  // שמות הקבוצות (groupMetadataCache) נשמרים לצמיתות ואינם נמחקים - מונע הודעות ללא שם קבוצה
  console.log("🌙 איפוס יומי (2:00): כל החיפושים הופסקו והזיכרון נוקה");
  recordEvent("system", "איפוס יומי ב-2:00: החיפושים הופסקו");
}, { timezone: "Asia/Jerusalem" });

// שאלה יומית ב-20:50 בקבוצת התיקונים: להתחיל חיפוש להיום (פנימי שמש)? כפתורים כן/לא, בלי מעורבות של Claude
const DAILY_SEARCH_YES = "כן, תתחיל חיפוש";
const DAILY_SEARCH_NO = "לא היום";
const DAILY_SEARCH_COMMAND = "פנוי שמש פנימי";
export async function sendDailySearchQuestion() {
  const mainSock = getMainBotSock();
  if (!mainSock || !getMainBotStatus().connected) return false;
  try {
    await sendCard(mainSock, BUG_REPORT_GROUP_JID, {
      text: "🚖 להתחיל חיפוש נסיעות בשבילך להיום (פנימי שמש)?",
      buttons: [{ id: DAILY_SEARCH_YES, text: DAILY_SEARCH_YES }, { id: DAILY_SEARCH_NO, text: DAILY_SEARCH_NO }],
    });
    return true;
  } catch (e) {
    console.log("שגיאה בשליחת השאלה היומית על חיפוש:", e.message);
    return false;
  }
}
// ראשון-חמישי בלבד, ולא בערב חג / חג
cron.schedule("50 20 * * 0-4", () => { if (shouldAskDailySearch()) sendDailySearchQuestion().catch(() => {}); }, { timezone: "Asia/Jerusalem" });
// אותה שאלה גם בצהריים ב-13:30 (ראשון-חמישי, לא בחג)
cron.schedule("30 13 * * 0-4", () => { if (shouldAskNoonSearch()) sendDailySearchQuestion().catch(() => {}); }, { timezone: "Asia/Jerusalem" });

async function handleDailySearchAnswer(text, send) {
  const t = String(text || "").trim();
  if (t === DAILY_SEARCH_NO) {
    await send("👍 לא מתחיל חיפוש היום.");
    return true;
  }
  if (t !== DAILY_SEARCH_YES) return false;
  try {
    const adminClean = getAdminSearchPhone();
    const r = await dashboardRuntime.driverSearch.apply(adminClean, DAILY_SEARCH_COMMAND);
    await send(r?.ok ? `✅ ${r.message || "החיפוש הופעל"}` : `⚠️ לא הצלחתי להפעיל חיפוש: ${r?.error || "שגיאה"}`);
  } catch (e) {
    await send(`⚠️ לא הצלחתי להפעיל חיפוש: ${e.message}`);
  }
  return true;
}

// שליחת דיווח לקבוצת תיקוני הבוט הייעודית (120363402521442927@g.us)
export async function sendBugReportToGroup(sock, reportText) {
  // 1. קודם כל: שליחה דרך הבוט הראשי (0555081810) שהוא חבר/מנהל קבוע בקבוצת התיקונים!
  // מבטיח 100% הגעה גם אם הנהג שמסמן דיסלייק כלל אינו חבר בקבוצה!
  const mainSock = getMainBotSock();
  if (mainSock && getMainBotStatus().connected) {
    try {
      await mainSock.sendMessage(BUG_REPORT_GROUP_JID, { text: reportText });
      return true;
    } catch (e) {
      console.error("שליחת דיווח באג דרך הבוט הראשי נכשלה:", e.message);
    }
  }

  // 2. גיבוי: הסוקט הנוכחי, ואז כל נהג מחובר עד שאחד מצליח.
  // מי שלא חבר בקבוצה נדחה ("forbidden"), ולכן קודם מי שרשום כחבר בה
  const members = groupMetadataCache.get(BUG_REPORT_GROUP_JID)?.participants || [];
  const isMember = (phone) => members.some((p) => [p.id, p.jid, p.phoneNumber].some((j) => cleanPhone(String(j || "").split("@")[0].split(":")[0]) === phone));
  const drivers = getHealthConnections().drivers
    .filter((d) => d.connected)
    .sort((x, y) => Number(isMember(cleanPhone(y.phone))) - Number(isMember(cleanPhone(x.phone))));
  const backups = new Set([sock, ...drivers.map((d) => getDriverSession(d.phone)?.sock)].filter((s) => s && s !== mainSock));
  for (const backup of backups) {
    let timer;
    try {
      await Promise.race([
        backup.sendMessage(BUG_REPORT_GROUP_JID, { text: reportText }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), 20000); }),
      ]);
      return true;
    } catch (e) {
      console.log("סוקט מקומי לא הצליח לשלוח לקבוצת הבאגים:", e.message);
    } finally {
      clearTimeout(timer);
    }
  }

  return false;
}

// הוואטסאפ של הנהג עצמו, כשהוא מחובר. כשהבוט הראשי מנותק, מה שהאפליקציה צריכה נשלח דרכו לצ'אט של הנהג עם עצמו
function ownDriverSock(phone) {
  const session = getDriverSession(phone);
  return session?.status === "connected" ? session.sock || null : null;
}

// עריכות הודעה בוואטסאפ מגיעות כהודעה חדשה. זוכרים אילו הודעות כבר נשלחו לכל נהג (שעתיים)
const alertedMsgIds = new Map(); // driver|group|msgId -> at
const ALERTED_TTL_MS = 2 * 60 * 60 * 1000;
export function editedOriginalId(m) {
  const msg = m?.message || {};
  const pm = msg.editedMessage?.message?.protocolMessage || msg.protocolMessage;
  if (!pm?.editedMessage) return null;
  return pm.key?.id || null;
}
export function markAlerted(driverPhone, groupJid, msgId, now = Date.now()) {
  if (!msgId) return;
  alertedMsgIds.set(`${driverPhone}|${groupJid}|${msgId}`, now);
  if (alertedMsgIds.size > 5000) for (const [k, at] of alertedMsgIds) if (now - at > ALERTED_TTL_MS) alertedMsgIds.delete(k);
}
export function wasAlerted(driverPhone, groupJid, msgId, now = Date.now()) {
  const at = alertedMsgIds.get(`${driverPhone}|${groupJid}|${msgId}`);
  return Boolean(at && now - at < ALERTED_TTL_MS);
}

// חילוץ טקסט מהודעה (כולל כיתוב של תמונה/וידאו ועטיפות של הודעות זמניות)
function extractMessageText(m) {
  let msg = m.message || {};
  for (let i = 0; i < 4; i++) {
    const inner =
      msg.ephemeralMessage?.message ||
      msg.viewOnceMessage?.message ||
      msg.viewOnceMessageV2?.message ||
      msg.documentWithCaptionMessage?.message ||
      msg.editedMessage?.message?.protocolMessage?.editedMessage;
    if (!inner) break;
    msg = inner;
  }
  // בדיקה מקיפה של תגובת כפתורים או תפריט נפתח (Interactive / Buttons / List / Native Flow)
  const interactiveText = extractInteractiveResponse(msg);
  if (interactiveText) return interactiveText;

  return String(
    msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.imageMessage?.caption ||
    msg.videoMessage?.caption ||
    msg.documentMessage?.caption ||
    msg.buttonsResponseMessage?.selectedButtonId ||
    msg.templateButtonReplyMessage?.selectedId ||
    ""
  ).trim();
}

// צ'אטים שאינם שיחה אמיתית: סטטוסים (סטוריז), רשימות תפוצה וערוצים - מתעלמים מהם לחלוטין
function isIgnorableJid(jid) {
  const j = String(jid || "");
  return j === "status@broadcast" || j.endsWith("@broadcast") || j.endsWith("@newsletter");
}

// אחרי ניתוק, וואטסאפ מוסר בבת אחת את כל מה שהצטבר (גם שעות אחורה). נסיעה ישנה כבר לא רלוונטית,
// ופקודה ישנה בפרטי (למשל "חפש") לא צריכה להתבצע באיחור. לכן:
// הודעה בקבוצה: רק עד 3 דקות. הודעה בפרטי: עד 15 דקות. מה שישן יותר לא מטופל בכלל.
export const MAX_GROUP_MESSAGE_AGE_SEC = 3 * 60;
export const MAX_PRIVATE_MESSAGE_AGE_SEC = 15 * 60;

export function messageAgeSec(m, now = Date.now()) {
  const rawTs = m?.messageTimestamp?.low ?? m?.messageTimestamp;
  const ts = Number(rawTs || 0);
  if (!ts) return 0;
  const tsSec = ts > 1e11 ? Math.floor(ts / 1000) : ts;
  return now / 1000 - tsSec;
}

export function isStaleMessage(m, isGroup = String(m?.key?.remoteJid || "").endsWith("@g.us"), now = Date.now()) {
  const age = messageAgeSec(m, now);
  return age > (isGroup ? MAX_GROUP_MESSAGE_AGE_SEC : MAX_PRIVATE_MESSAGE_AGE_SEC);
}
let staleSkipped = 0;
let staleLogTimer = null;
const undecryptedGroupIds = new Map(); // driver|msgId -> זמן הכישלון
const groupDiagByDriver = new Map(); // driverPhone -> { total, undecrypted, stale, lastStub }
function groupDiag(phone) {
  if (!groupDiagByDriver.has(phone)) groupDiagByDriver.set(phone, { total: 0, undecrypted: 0, stale: 0, lastStub: "" });
  return groupDiagByDriver.get(phone);
}
setInterval(() => {
  // נהג עם חיפוש פעיל שלא הגיעה אליו אף הודעת קבוצה - גם הוא נרשם (0 הודעות)
  try {
    for (const [phone, st] of Object.entries(getAllUserSearches())) if (st?.active) groupDiag(cleanPhone(phone));
  } catch (e) {}
  // כל נהג מחובר מופיע בסיכום (גם בלי חיפוש פעיל), כדי לראות שהודעות מהקבוצות שלו מגיעות בכלל
  try {
    for (const d of getAllSessionsSummary().drivers || []) if (d.status === "connected") groupDiag(cleanPhone(d.phone));
  } catch (e) {}
  for (const [phone, g] of groupDiagByDriver) {
    const ok = g.total - g.undecrypted - g.stale;
    const rc = takeDriverRawGroupCount(phone);
    const raw = rc ? rc.raw - rc.skipped : null; // הודעות חיות (בלי מצבור ישן שדולג)
    console.log(`📥 [קבוצות נהג ${phone}] 10 דק': הגיעו מוואטסאפ ${rc?.raw ?? "?"}${rc?.skipped ? ` (מתוכן ${rc.skipped} מצבור ישן שדולג, האחרונה בת ${rc.lastSkipAgeMin} דק')` : ""} | פרטיות/אחרות ${rc?.other ?? "?"} | מסומנות מצבור ${rc?.offline ?? "?"} | מצבור נגמר: ${rc ? (rc.offlineDone ? "כן" : "לא") : "?"} | עובדו ${g.total} | תקינות ${ok} | לא פוענחו ${g.undecrypted}${g.undecrypted ? ` (${g.lastStub})` : ""} | חזרו מפוענחות ${g.recovered || 0}${g.recovered ? ` (עד ${g.recoverSec} שנ')` : ""} | באיחור ${g.stale}`);
    // תיקון אוטומטי רק לנהג עם חיפוש פעיל (נהג בלי חיפוש רק מופיע בסיכום)
    if (g.total || !isDriverSessionConnected(phone) || !getAllUserSearches()[phone]?.active) continue;
    if (raw >= 20) {
      // הודעות הגיעו מוואטסאפ אבל לא עברו עיבוד: החיבור של הנהג תקוע - מתחברים מחדש (אותם פרטים, שניות ספורות)
      restartDriverSocket(phone, `${raw} הודעות קבוצה הגיעו ולא עובדו ב-10 דקות`);
      recordEvent("system", `חיבור הנהג ${phone} היה תקוע (הודעות קבוצה לא עובדו) - חובר מחדש`);
    } else {
      // וואטסאפ לא שלח בכלל הודעות קבוצה למכשיר: מסמנים אותו מחדש כפעיל (בלי ניתוק)
      ensureDriverActive(phone, "0 הודעות קבוצה ב-10 דקות").catch(() => {});
    }
  }
  groupDiagByDriver.clear();
}, 10 * 60 * 1000).unref?.();

function noteStaleSkipped() {
  staleSkipped++;
  if (staleLogTimer) return;
  staleLogTimer = setTimeout(() => {
    console.log(`⏭️ דולגו ${staleSkipped} הודעות ישנות שהגיעו באיחור (אחרי ניתוק). לא נשלחו כנסיעות`);
    staleSkipped = 0;
    staleLogTimer = null;
  }, 10000);
  staleLogTimer.unref?.();
}

// עיצוב מספר ישראלי בצורה קריאה ונוחה לחיוג (05X-XXXXXXX)
export function formatIsraeliPhone(raw) {
  if (!raw) return "";
  let digits = String(raw).replace(/\D/g, "");
  if (digits.startsWith("972") && digits.length >= 11) {
    digits = "0" + digits.slice(3);
  }
  if (digits.length === 10 && digits.startsWith("05")) {
    return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  }
  return raw;
}

// חילוץ מספר טלפון מתוך טקסט הודעת הנסיעה (wa.me, אזכורי סדרן, מספרי נייד)
export function extractPhoneFromText(rawText) {
  if (!rawText) return null;
  const s = String(rawText);

  // 1. קישורי wa.me
  const waMatch = s.match(/(?:wa\.me\/(?:\+?972|0)?|api\.whatsapp\.com\/send\?phone=(?:\+?972|0)?)(5\d{8})/i);
  if (waMatch && waMatch[1]) {
    return `0${waMatch[1]}`;
  }

  // 2. מספרי טלפון ישראליים עם מילת הקשר (סדרן, טלפון, נייד, וכו')
  const ctxMatch = s.match(/(?:סדרן|טלפון|נייד|פלאפון|וואטסאפ|ווצאפ|לחיוג|פרטי|דברו|ליצירת קשר|בטל|טל)[:\s\-]*([05]\d[- ]?\d{3}[- ]?\d{4}|05\d{8})/i);
  if (ctxMatch && ctxMatch[1]) {
    const digits = ctxMatch[1].replace(/\D/g, "");
    if (digits.length === 10 && digits.startsWith("05")) return digits;
    if (digits.length === 9 && digits.startsWith("5")) return `0${digits}`;
  }

  // 3. מספרי טלפון ישראליים סטנדרטיים בטקסט (05X-XXXXXXX או 05XXXXXXXX)
  const phoneMatches = s.match(/(?:^|[^\d])(05\d[- ]?\d{3}[- ]?\d{4}|05\d{8})(?:$|[^\d])/g);
  if (phoneMatches && phoneMatches.length > 0) {
    for (const match of phoneMatches) {
      const clean = match.replace(/\D/g, "");
      if (clean.length === 10 && clean.startsWith("05")) {
        return clean;
      }
    }
  }

  // 4. מספר בינלאומי: +972 5X-XXX-XXXX או 9725XXXXXXXX
  const intlMatch = s.match(/(?:^|[^\d])(?:\+?972[- ]?)(5\d[- ]?\d{3}[- ]?\d{4}|5\d{8})(?:$|[^\d])/);
  if (intlMatch && intlMatch[1]) {
    const clean = intlMatch[1].replace(/\D/g, "");
    if (clean.length === 9 && clean.startsWith("5")) {
      return `0${clean}`;
    }
  }

  return null;
}

// מראה התראת הנסיעה: ride-alert-text.js. מספר הנסיעה רץ ונשמר בדיסק
const rideCounter = createRideCounter(path.join(__dirname, "driver-app-data", "ride-seq.json"), {
  onError: (err) => console.error("מונה נסיעות:", err?.message),
});

// שליחת הודעה עם ניסיון ציטוט, ובמקרה כשל - בלי ציטוט
async function trySend(sock, jid, content, quoted) {
  if (!sock) return null;
  // בדיקה מקדימה האם חיבור ה-WebSocket פתוח (מונע זריקת שגיאות Connection Closed בעת ניתוק רגעי)
  if (sock.ws && typeof sock.ws.readyState === "number" && sock.ws.readyState !== 1) {
    return null;
  }
  if (quoted) {
    try {
      return await sock.sendMessage(jid, content, { quoted });
    } catch (e) {
      console.log(`שליחה עם ציטוט נכשלה (${e.message}), מנסה בלי ציטוט`);
    }
  }
  try {
    return await sock.sendMessage(jid, content);
  } catch (e) {
    console.log(`שליחה ללא ציטוט נכשלה (${e.message})`);
    return null;
  }
}


// קבלת ההתראה האחרונה ביותר שנשלחה לנהג (לחילוץ נסיעה כשהנהג משיב "תן" ללא ציטוט)
export function getLatestAlertForDriver(driverPhone, maxAgeMs = 5 * 60 * 1000) {
  const clean = cleanPhone(driverPhone);
  let latest = null;
  const now = Date.now();
  for (const info of sentAlertsCache.values()) {
    if (!info.twinOf && cleanPhone(info.driverPhone) === clean) {
      if (now - (info.sentAt || 0) <= maxAgeMs) {
        if (!latest || info.sentAt > latest.sentAt) {
          latest = info;
        }
      }
    }
  }
  return latest;
}


// שליחת מענה "תן" כתגובה המצטטת את הודעת הנסיעה (עם גיבוי אם הציטוט הבין-צ'אטי נדחה)
export async function sendRideClaimReply(sock, targetJid, text, quoteObj) {
  if (!sock || !targetJid) return false;

  // 1. ניסיון שליחה עם הציטוט המלא (כולל מזהה קבוצת המקור)
  if (quoteObj) {
    try {
      await sock.sendMessage(targetJid, { text }, { quoted: quoteObj });
      return true;
    } catch (e) {
      console.log(`שליחה עם ציטוט מקורי ל-${targetJid} נכשלה (${e.message}), מנסה ציטוט מותאם`);
    }

    // 2. ניסיון ציטוט כאשר remoteJid מכוון לצ'אט היעד
    try {
      const adaptedQuote = {
        key: {
          ...quoteObj.key,
          remoteJid: targetJid,
        },
        message: quoteObj.message,
      };
      await sock.sendMessage(targetJid, { text }, { quoted: adaptedQuote });
      return true;
    } catch (e2) {
      console.log(`שליחה עם ציטוט מותאם ל-${targetJid} נכשלה (${e2.message}), מנסה ללא ציטוט`);
    }
  }

  // 3. גיבוי אחרון: שליחה ללא ציטוט
  try {
    await sock.sendMessage(targetJid, { text });
    return true;
  } catch (err) {
    console.error(`שליחה ל-${targetJid} נכשלה:`, err.message);
    return false;
  }
}




// ניקוי ובניית ציטוט בטוח של הודעת הקבוצה המקורית (לחיצה על הציטוט קופצת להודעה בקבוצה ללא שגיאות הצפנה)
function buildSafeGroupQuote(originalMsg, fallbackText = "נסיעה") {
  const origKey = originalMsg?.key;
  if (!origKey?.id || !originalMsg?.message) return null;

  let msg = originalMsg.message;
  while (msg) {
    if (msg.ephemeralMessage?.message) msg = msg.ephemeralMessage.message;
    else if (msg.viewOnceMessage?.message) msg = msg.viewOnceMessage.message;
    else if (msg.viewOnceMessageV2?.message) msg = msg.viewOnceMessageV2.message;
    else if (msg.documentWithCaptionMessage?.message) msg = msg.documentWithCaptionMessage.message;
    else break;
  }

  const quoteText = (
    msg?.conversation ||
    msg?.extendedTextMessage?.text ||
    msg?.imageMessage?.caption ||
    msg?.videoMessage?.caption ||
    fallbackText
  ).trim();

  return {
    key: {
      remoteJid: origKey.remoteJid,
      id: origKey.id,
      fromMe: false,
      participant: origKey.participant || (origKey.remoteJid?.endsWith("@g.us") ? undefined : origKey.remoteJid),
    },
    message: {
      conversation: quoteText || "נסיעה",
    },
  };
}

// שליחת התראת נסיעה לנהג עם ציטוט הודעת הקבוצה המקורית
async function deliverRideAlert(driverSock, driverPhone, rideData, originalMsg) {
  // מנוי שהסתיים: בלי התראות בוואטסאפ, בטלגרם ובאפליקציה עד החידוש (פטור לעולם לא נחסם)
  if (billing.isBlocked(driverPhone)) return { ok: false, blocked: true, error: "המנוי הסתיים" };
  // האפליקציה מקבלת מיד, ואחרי השליחה מקושרת לאותה רשומה כדי שנעילת התפיסה תהיה משותפת
  const appRide = driverApp.addRide(driverPhone, rideData);
  let result;
  try {
    result = await deliverToMessengers(driverSock, driverPhone, rideData, originalMsg);
    return result;
  } finally {
    if (appRide) {
      const alertId = result?.alertId || cacheAppOnlyAlert(appRide, rideData, originalMsg);
      driverApp.linkAlert(appRide, alertId);
      if (result) result.alertId = alertId;
    }
  }
}

// קבוצות מועדפות: אותה נסיעה הגיעה שוב, הפעם מקבוצה שהנהג סימן כמועדפת.
// לא שולחים התראה שנייה. ההתראה שכבר נשלחה "עוברת" לקבוצה הזו: ת (מהכפתור, מההקלדה ומהאפליקציה) יישלח כאן.
// אם ההתראה הראשונה עוד בשליחה, ההעברה נעשית מיד אחריה
async function preferGroupForDuplicate(sock, driverPhone, ref, dupMsg) {
  if (!ref || ref.switched) return false;
  let preferred = [];
  try {
    preferred = driverApp.preferredGroupsOf(driverPhone);
  } catch (e) {}
  if (!preferred.includes(dupMsg.jid) || preferred.includes(ref.groupJid)) return false;
  if (!ref.alertId) {
    ref.pendingSwitch = dupMsg;
    return false;
  }
  const info = sentAlertsCache.get(ref.alertId);
  if (!info || info.claimed || info.isTelegram) return false;
  const { jid, groupName, text, cleanedText, m } = dupMsg;
  const senderPhone = await getRealSenderPhone(sock, jid, m, text).catch(() => info.senderPhone);
  const senderName = m.pushName || info.senderName || "סדרן";
  const senderJid = m.key?.participant || m.key?.remoteJid || null;
  const moved = { groupName, groupJid: jid, senderName, senderPhone, senderJid, originalMsgKey: m.key || null };
  Object.assign(info, moved, { rawText: text, originalMessage: m.message || null, preferredGroup: true });
  info.rideData = { ...(info.rideData || {}), ...moved, rawText: text, cleanedText: cleanedText || info.rideData?.cleanedText };
  ref.groupJid = jid;
  ref.switched = true;
  persistAlertsCacheSoon();
  driverApp.moveRideGroup(driverPhone, ref.alertId, { group: groupName, groupJid: jid });
  recordEvent("preferred_group", `נהג ${driverPhone}: הנסיעה עברה לקבוצה המועדפת ${groupName}`);
  // בלי הודעה נוספת לנהג (בקשת הנהג): ההעברה שקטה, ות פשוט יישלח בקבוצה המועדפת
  return true;
}

// אותה נסיעה הגיעה גם מהמקור השני (טלגרם / וואטסאפ): בלי התראה שנייה. הנסיעה באפליקציה מסומנת "גם וגם",
// ואפשר לתפוס אותה בכל אחת משתי הדרכים. אם ההתראה הראשונה עוד בשליחה, האיחוד נעשה מיד אחריה
function mergeSource(driverPhone, ref, twin) {
  if (!canMergeSource(ref, twin.source)) return false;
  if (!ref.alertId) {
    ref.pendingTwin ||= twin;
    return false;
  }
  const first = sentAlertsCache.get(ref.alertId);
  if (!first || first.claimed) return false;
  const id = twinAlertId(ref.alertId);
  if (!driverApp.addSource(driverPhone, ref.alertId, twin.rideData, id)) return false;
  // sentAt של הראשונה: המקור השני לא הופך ל"נסיעה האחרונה" ולא מאריך את הזמן לבקש
  cacheAlert(id, driverPhone, twin.rideData, twin.originalMsg, { twinOf: ref.alertId, sentAt: first.sentAt });
  ref.merged = true;
  recordEvent("filter_dup", `🔗 נהג ${driverPhone}: אותה נסיעה גם ב${twin.source === "telegram" ? "טלגרם" : "וואטסאפ"}, אוחדה`, {
    text: String(twin.rideData.cleanedText || "").slice(0, 2000),
    group: twin.rideData.groupName,
    driver: driverPhone,
  });
  announceSecondSource(driverPhone, first, id).catch((err) => recordError("second_source", err, { driverPhone }));
  return true;
}

// בוואטסאפ אי אפשר להוסיף כפתור להתראה שכבר נשלחה. לכן הודעה קצרה שמצטטת אותה, עם שתי דרכי התפיסה.
// "ת" בציטוט להודעה הזו מבקש דרך המקור השני
async function announceSecondSource(driverPhone, first, twinId) {
  const sock = getMainBotStatus().connected ? getMainBotSock() : null;
  const jid = getDestinationJid(driverPhone);
  // ההתראה הראשונה לא הגיעה לוואטסאפ (רק לטלגרם או לאפליקציה): אין על מה להוסיף
  if (!sock || !jid || /^(?:tg|app)-/.test(first.msgId)) return;
  const text = first.rideData?.cleanedText || first.rawText || "נסיעה";
  const quoted = { key: { remoteJid: jid, id: first.msgId, fromMe: true }, message: { conversation: text } };
  const sent = await sendCard(sock, jid, ui.secondSourceCard({ text, firstId: first.msgId, twinId, firstIsTelegram: Boolean(first.isTelegram) }), { quoted });
  const twin = sentAlertsCache.get(twinId);
  if (sent?.key?.id && twin) {
    sentAlertsCache.set(sent.key.id, twin);
    persistAlertsCacheSoon();
  }
}

// ref של נסיעה שכבר הגיעה מהמקור האחר, ועוד לא אוחדה
function canMergeSource(ref, source) {
  return Boolean(ref?.source) && ref.source !== source && !ref.merged;
}

// ההתראה הראשונה נשלחה: מעכשיו אפשר לאחד אליה, כולל מה שהגיע בזמן השליחה
function alertDelivered(driverPhone, ref, alertId) {
  ref.alertId = alertId || null;
  if (ref.alertId && ref.pendingTwin) mergeSource(driverPhone, ref, ref.pendingTwin);
  ref.pendingTwin = null;
}

// וואטסאפ וטלגרם לא מסרו: הנהג עדיין יכול לבקש את הנסיעה מהאפליקציה
function cacheAppOnlyAlert(appRide, rideData, originalMsg) {
  return cacheAlert(`app-${appRide.id}`, appRide.phone, rideData, originalMsg);
}

function cacheAlert(id, driverPhone, rideData, originalMsg, extra = {}) {
  sentAlertsCache.set(id, {
    ...rideData,
    msgId: id,
    rideData,
    rawText: rideData.rawText || rideData.cleanedText,
    driverPhone,
    groupJid: rideData.groupJid || originalMsg?.key?.remoteJid || null,
    senderJid: rideData.senderJid || originalMsg?.key?.participant || null,
    originalMsgKey: rideData.originalMsgKey || originalMsg?.key || null,
    originalMessage: originalMsg?.message || null,
    sentAt: Date.now(),
    ...extra,
  });
  persistAlertsCacheSoon();
  return id;
}

async function deliverToMessengers(driverSock, driverPhone, rideData, originalMsg) {
  const rideNo = rideCounter.next();
  // הנוסח של הנהג ("נוסח התראה"), או המראה הרגיל
  let template = "";
  try {
    template = driverApp.getStyle(driverPhone).alert;
  } catch (e) {}
  // סדרן מועדף של הנהג: שורה בולטת בראש ההתראה
  let star = "";
  try {
    if (driverApp.isFavorite(driverPhone, rideData)) star = "⭐ *סדרן מועדף*\n";
  } catch (e) {}
  const alertMsg = rideData.customAlertText || star + buildRideAlertText(rideData, { rideNo, template });
  // עם כפתור "✋ ת": אותה הודעה, וההוראה מזכירה את הכפתור
  const buttonsMsg = rideData.customAlertText || star + buildRideAlertText(rideData, { rideNo, buttons: true, template });
  // בניית רשימת יעדי שליחה עם גיבוי:
  // 1. יעד ראשי (LID או מזהה מותאם)
  // 2. יעד טלפון ישיר רגיל (@s.whatsapp.net) כגיבוי בטוח אם ה-LID נכשל או מנותק!
  const targetJids = [];
  const primaryJid = getDestinationJid(driverPhone);
  if (primaryJid) targetJids.push(primaryJid);
  const cleanP = cleanPhone(driverPhone);
  if (cleanP) {
    const directJid = `${cleanP}@s.whatsapp.net`;
    if (!targetJids.includes(directJid)) targetJids.push(directJid);
  }

  const attempts = [];

  const mainSock = getMainBotSock();
  if (mainSock && getMainBotStatus().connected) attempts.push({ via: "main", sock: mainSock });

  const ownDriverSess = getDriverSession(driverPhone);
  if (ownDriverSess?.sock && ownDriverSess?.status === "connected") {
    attempts.push({ via: "driver-self", sock: ownDriverSess.sock });
  } else if (driverSock) {
    attempts.push({ via: "driver-sock", sock: driverSock });
  }

  // ציטוט הודעת הקבוצה המקורית (לחיצה על הציטוט קופצת להודעה בקבוצה)
  const quotedGroupMsg = buildSafeGroupQuote(originalMsg, rideData.cleanedText || "נסיעה");

  // שליחת ההתראה במקביל גם לטלגרם של הנהג (לקבוצה "נסיעות זמינות מהבוט" ולהודעות השמורות בפרטי)
  let tgResultPromise = null;
  try {
    tgResultPromise = sendRideAlertToTelegram(driverPhone, rideData, originalMsg).catch((tgErr) => {
      console.log(`ℹ️ [טלגרם] שליחה לנהג ${driverPhone} דולגה:`, tgErr.message);
      return { ok: false };
    });
  } catch (e) {}

  let lastError = null;
  for (const a of attempts) {
    for (const jid of targetJids) {
      try {
        let sentMsg = null;
        // כפתורים (ת / טלגרם / סדרן / תפריט) - רק מהבוט הראשי ורק אם נבחר פורמט שעובד; אחרת טקסט רגיל עם ציטוט
        if (a.via === "main" && getInteractiveVariant() !== "off") {
          try {
            sentMsg = await sendRideAlertInteractive(a.sock, jid, { body: buttonsMsg, quoted: quotedGroupMsg, fallbackText: alertMsg });
          } catch (e) {
            console.log(`ℹ️ [כפתורים] התראה עם כפתורים נכשלה (${e.message}) - שולח טקסט`);
            sentMsg = null;
          }
        }
        if (!sentMsg) sentMsg = await trySend(a.sock, jid, { text: alertMsg }, quotedGroupMsg);
        if (!sentMsg) continue;

        if (sentMsg.key?.id) {
          sentAlertsCache.set(sentMsg.key.id, {
            msgId: sentMsg.key.id,
            rideData,
            rawText: rideData.rawText || rideData.cleanedText,
            driverPhone,
            groupName: rideData.groupName,
            groupJid: rideData.groupJid || originalMsg?.key?.remoteJid || null,
            senderName: rideData.senderName,
            senderPhone: rideData.senderPhone,
            senderJid: rideData.senderJid || originalMsg?.key?.participant || originalMsg?.key?.remoteJid || null,
            originalMsgKey: rideData.originalMsgKey || originalMsg?.key || null,
            originalMessage: originalMsg?.message || null,
            isTelegram: Boolean(rideData.isTelegram),
            telegramChatId: rideData.telegramChatId || null,
            telegramMsgId: rideData.telegramMsgId || null,
            telegramUrl: rideData.telegramUrl || null,
            hasInlineButtons: Boolean(rideData.hasInlineButtons),
            telegramOriginalMessage: rideData.telegramOriginalMessage || null,
            searchDesc: rideData.searchDesc,
            matchedReason: rideData.matchedReason || null,
            matchedSearch: rideData.matchedSearch || null,
            activeSearchesSnapshot: rideData.activeSearchesSnapshot || null,
            rideNo,
            sentAt: Date.now(),
          });
          if (sentAlertsCache.size > ALERTS_CACHE_MAX) {
            sentAlertsCache.delete(sentAlertsCache.keys().next().value);
          }
          persistAlertsCacheSoon();
        }
        return { ok: true, via: a.via, alertId: sentMsg.key?.id };
      } catch (err) {
        lastError = err;
        console.error(`❌ שליחת התראה לנהג ${driverPhone} דרך ${a.via} ל-${jid} נכשלה:`, err.message);
        console.log("🔎 QUOTE-KEY", rideData.groupName, JSON.stringify({ key: originalMsg?.key, type: Object.keys(originalMsg?.message || {})[0] }));
      }
    }
  }

  // אם שליחה בוואטסאפ לא הצליחה (למשל סוקט מנותק), בודקים האם נשלח בהצלחה לטלגרם
  if (tgResultPromise) {
    const tgRes = await tgResultPromise;
    if (tgRes?.ok && tgRes.sentCount > 0) {
      // נשלח רק בטלגרם - שומרים גם לרדאר באתר כדי שהנסיעה תוצג שם
      const tgId = `tg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      sentAlertsCache.set(tgId, {
        msgId: tgId,
        rideData,
        rawText: rideData.rawText || rideData.cleanedText,
        driverPhone,
        groupName: rideData.groupName,
        senderName: rideData.senderName,
        senderPhone: rideData.senderPhone,
        isTelegram: Boolean(rideData.isTelegram),
        telegramChatId: rideData.telegramChatId || null,
        telegramMsgId: rideData.telegramMsgId || null,
        telegramUrl: rideData.telegramUrl || null,
        hasInlineButtons: Boolean(rideData.hasInlineButtons),
        buttonsList: rideData.buttonsList || [],
        searchDesc: rideData.searchDesc,
        sentAt: Date.now(),
      });
      persistAlertsCacheSoon();
      return { ok: true, via: "telegram", alertId: tgId };
    }
  }

  return { ok: false, error: lastError?.message || "אין סוקט זמין לשליחה" };
}

// מעקב דיסלייקים שכבר טופלו למניעת כפילויות (Baileys מפעיל גם upsert וגם reaction)
const handledReactions = new Map();

export async function handleReaction(sock, reactions, sessionContext = {}) {
  const items = Array.isArray(reactions) ? reactions : [reactions];

  for (const item of items) {
    if (!item) continue;
    const reactionText = item.reaction?.text ?? item.text ?? "";
    const targetMsgId = item.reaction?.key?.id || item.key?.id;

    if (!targetMsgId) continue;

    // רק דיסלייק (👎)
    if (!reactionText.includes("👎")) continue;

    // התעלמות מוחלטת מתגובות בתוך קבוצות (מונע לחלוטין דיווחי שווא מוקדם בבוקר כשמשתמשי קבוצות מסמנים דיסלייק!)
    const reactionChat = item.reaction?.key?.remoteJid || item.key?.remoteJid || "";
    if (String(reactionChat).endsWith("@g.us")) continue;

    // רק תגובות על הודעות שהבוט עצמו שלח לנהג
    const alertInfo = sentAlertsCache.get(targetMsgId);
    if (!alertInfo) continue;

    // צינון מניעת דיווח כפול
    const dedupeKey = `${targetMsgId}|${reactionText}`;
    const nowTs = Date.now();
    if (handledReactions.has(dedupeKey) && nowTs - handledReactions.get(dedupeKey) < 30000) continue;
    handledReactions.set(dedupeKey, nowTs);
    if (handledReactions.size > 500) handledReactions.delete(handledReactions.keys().next().value);

    console.log(`👎 [דיסלייק על הודעת בוט] ${targetMsgId} מנהג: ${alertInfo.driverPhone}`);
    const nowFormatted = new Date().toLocaleString("he-IL", { timeZone: "Asia/Jerusalem" });

    let reportMsg = `🐞 *דיווח תקלה / נסיעה לא רלוונטית (דיסלייק 👎)*\n`;
    reportMsg += `━━━━━━━━━━━━━━━━━━━━\n`;
    reportMsg += `🚕 *הנסיעה שנשלחה:*\n${alertInfo.rideData?.cleanedText || alertInfo.rawText}\n`;
    reportMsg += `━━━━━━━━━━━━━━━━━━━━\n`;
    if (alertInfo.rawText && alertInfo.rawText !== alertInfo.rideData?.cleanedText) {
      reportMsg += `📌 *טקסט גולמי מקורי:*\n${alertInfo.rawText}\n`;
      reportMsg += `━━━━━━━━━━━━━━━━━━━━\n`;
    }
    reportMsg += `👤 *נהג מדווח:* ${alertInfo.driverPhone}\n`;
    reportMsg += `📍 *קבוצה מקורית:* ${alertInfo.groupName} (${alertInfo.groupJid || "לא זמין"})\n`;
    reportMsg += `🏷️ *סדרן:* ${alertInfo.senderName} (${alertInfo.senderPhone})\n`;
    reportMsg += `⏱️ *זמן הדיווח:* ${nowFormatted}\n`;
    reportMsg += `━━━━━━━━━━━━━━━━━━━━\n`;

    // 1. פירוט כל החיפושים שהיו פעילים לנהג באותו רגע
    const driverState = getUserSearch(alertInfo.driverPhone);
    const activeSearches = alertInfo.activeSearchesSnapshot || (driverState?.searches || []);
    if (activeSearches && activeSearches.length > 0) {
      reportMsg += `📋 *כל החיפושים שהיו פעילים לנהג באותו רגע (${activeSearches.length}):*\n`;
      activeSearches.forEach((s, idx) => {
        const desc = describeMode ? describeMode(s) : (s.mode || "");
        reportMsg += `${idx + 1}. ${s.displayText} (${desc})\n`;
      });
      reportMsg += `━━━━━━━━━━━━━━━━━━━━\n`;
    }

    // 2. החיפוש הספציפי שתפס את הנסיעה וסיבת ההתאמה
    reportMsg += `🎯 *החיפוש שהתאים בשרת:* ${alertInfo.searchDesc}\n`;
    if (alertInfo.matchedReason) {
      reportMsg += `💡 *סיבת ההתאמה בשרת:* ${alertInfo.matchedReason}\n`;
    }

    // 3. ניתוח אבחון ומוקדים שזוהו בנסיעה
    try {
      const places = findPlaces(alertInfo.rideData?.cleanedText || alertInfo.rawText || "");
      if (places && places.length > 0) {
        const detected = places.map((p) => `${p.phrase} (${p.city})`).join(", ");
        reportMsg += `📍 *מוקדים שזוהו בטקסט:* ${detected}\n`;
      }
    } catch (e) {}

    reportMsg += `━━━━━━━━━━━━━━━━━━━━\n`;
    reportMsg += `💡 דיסלייק 👎 שסומן ישירות ע"י הנהג. נמשך מקסימום מידע מהשרת לטיפול מיידי בבאג.`;

    const sent = await sendBugReportToGroup(sock, reportMsg);
    console.log(`📤 [דיווח לקבוצת תיקונים ${BUG_REPORT_GROUP_JID}]: ${sent ? "נשלח בהצלחה ✅" : "כשל בשליחה ❌"}`);
    recordEvent("system", `נשלח דיווח 👎 לקבוצת התיקונים עבור הודעה ${targetMsgId}`);

    await finishDislike(sock, item, alertInfo, targetMsgId, sessionContext);
  }
}

// אחרי טיפול בדיסלייק: הבוט מסמן 🫡, וה-👎 של הנהג יורד לבד (מהוואטסאפ המקושר שלו). נשאר רק הפרצוף
async function finishDislike(sock, item, alertInfo, targetMsgId, sessionContext = {}) {
  const mainSock = getMainBotSock() || (sessionContext.isMainBot ? sock : null);
  const botJid = mainSock?.user?.id ? `${String(mainSock.user.id).split(":")[0].split("@")[0]}@s.whatsapp.net` : "";
  const reactionKey = item.reaction?.key || item.key || {};
  // הצ'אט של הנהג אצל הבוט: כשהתגובה הגיעה לבוט זה הצ'אט שלה, וכשהגיעה מהסשן של הנהג זה המספר שלו
  const driverChat = sessionContext.isMainBot ? reactionKey.remoteJid : getDestinationJid(alertInfo.driverPhone);
  try {
    if (mainSock && driverChat) {
      await mainSock.sendMessage(driverChat, { react: { text: "🫡", key: { remoteJid: driverChat, id: targetMsgId, fromMe: true } } });
    }
  } catch (e) {}
  try {
    const session = getDriverSession(alertInfo.driverPhone);
    const driverSock = session?.status === "connected" ? session.sock : null;
    if (driverSock && botJid) {
      await driverSock.sendMessage(botJid, { react: { text: "", key: { remoteJid: botJid, id: targetMsgId, fromMe: false } } });
    }
  } catch (e) {}
}

// שליחת הודעת אישור הצטרפות והדרכת קישור ווב לנהג
export async function sendApprovalAndOnboarding(targetPhone, targetName = "נהג") {
  const sock = getMainBotSock();
  if (!sock) return;

  const adminClean = cleanPhone(loadUsersData().adminPhone);
  if (adminClean && cleanPhone(targetPhone) === adminClean) return;

  const recipientJid = getDestinationJid(targetPhone);
  const isTargetLid = isLid(targetPhone) || recipientJid.endsWith("@lid");

  try {
    await sendCard(sock, recipientJid, ui.approvedCard({ name: targetName, needsPhone: isTargetLid }));
    recordEvent("command", `נשלחה הודעת אישור והדרכה לנהג: ${targetName} (${recipientJid})`);
  } catch (err) {
    console.error(`שגיאה בשליחת הודעת אישור ל-${recipientJid}:`, err.message);
    recordError("send_approval", err, { recipientJid, targetPhone, targetName });
  }

  // גם בטקסט רגיל למספר הטלפון האמיתי: הודעת כפתורים למספר המוסתר (LID) נתקעה אצל נהגים ב"ממתין להודעה"
  const phoneJid = plainApprovalJid(targetPhone);
  if (phoneJid) {
    try {
      await sock.sendMessage(phoneJid, { text: ui.approvedPlainText({ name: targetName }) });
      console.log(`✅ [אישור נהג] נשלח גם טקסט רגיל ל-${phoneJid}`);
    } catch (err) {
      console.error(`שגיאה בשליחת טקסט האישור ל-${phoneJid}:`, err.message);
      recordError("send_approval_plain", err, { phoneJid, targetName });
    }
  }
}

// מצב הנהג שהמסכים צריכים (bot-ui.js)
function getScreenContext(phone) {
  return {
    linkState: getDriverLinkState(phone),
    search: getUserSearch(phone),
    telegram: getTelegramStatus(phone),
    botLink: getBotLinkStatus(phone),
    publish: { lists: publisher.getLists(cleanPhone(phone)) },
    app: latestApp(),
    approved: isUserApproved(phone),
  };
}

const DRIVER_SCREENS = {
  menu: ui.menuCard,
  searches: ui.searchesCard,
  howSearch: ui.howSearchCard,
  howClaim: ui.howClaimCard,
  guide: ui.guideCard,
  connections: ui.connectionsCard,
  connectHelp: ui.connectHelpCard,
  telegram: ui.telegramCard,
  telegramBot: ui.telegramBotCard,
  disconnect: ui.disconnectCard,
  publish: ui.publishHomeCard,
  howPublish: ui.howPublishCard,
  publishLists: ui.publishListsCard,
  app: ui.appCard,
};

async function sendDriverScreen(sock, jid, phone, screen) {
  return await sendCard(sock, jid, DRIVER_SCREENS[screen](getScreenContext(phone)));
}

// שינוי חיפוש מהאתר -> הודעה לנהג מהבוט הראשי. מחזיר: sent | sending | unchanged | offline | failed
async function notifySearchChangedFromSite(phone, before, after) {
  const signature = (st) =>
    st?.active ? st.searches.map((s) => `${s.mode}|${s.origin}|${s.destination || ""}`).sort().join(";") : "";
  if (signature(before) === signature(after)) return "unchanged";

  const sock = getMainBotSock();
  if (!sock || !getMainBotStatus().connected) return "offline";

  const card = ui.siteSearchCard({ before, after, linkState: getDriverLinkState(phone) });
  const jid = getDestinationJid(phone);
  // מספר המנהל הוא לניהול בלבד (כפתורי הנהג לא פועלים בו), ולכן הוא מקבל טקסט בלבד
  const sending = (isUserAdmin(phone) ? sock.sendMessage(jid, { text: card.text }) : sendCard(sock, jid, card))
    .then(() => "sent")
    .catch((e) => {
      console.error(`הודעה לנהג ${phone} על שינוי חיפוש מהאתר נכשלה:`, e.message);
      return "failed";
    });

  let timer;
  const slow = new Promise((resolve) => { timer = setTimeout(() => resolve("sending"), 6000); });
  const result = await Promise.race([sending, slow]);
  clearTimeout(timer);
  return result;
}

// זיהוי ופענוח מספר טלפון אמיתי של סדרן/שולח (מניעת מזהי LID חסויים וחילוץ מהטקסט)
async function getRealSenderPhone(sock, groupJid, msg, rideText = "") {
  const key = msg?.key || {};

  if (key.fromMe) {
    const me = cleanPhone(sock?.user?.id || sock?.user?.phone);
    if (me && !isLid(me)) return me;
  }

  for (const raw of [key.participantAlt, key.participantPN, key.participant, msg?.participant]) {
    const num = cleanPhone(raw);
    if (num && num.length >= 9 && num.length <= 12 && !isLid(raw)) {
      return num;
    }
  }

  const lid = [key.participant, key.participantAlt, msg?.participant].find((j) => String(j || "").endsWith("@lid"));

  if (lid) {
    try {
      const mapped = await sock.signalRepository?.lidMapping?.getPNForLID(lid);
      const num = cleanPhone(mapped);
      if (num && !isLid(num)) return num;
    } catch (e) {}

    try {
      const rawLid = lid.split("@")[0].split(":")[0];
      for (const fresh of [false, true]) {
        let metadata = groupMetadataCache.get(groupJid);
        if (!metadata || fresh) {
          metadata = await sock.groupMetadata(groupJid);
          if (metadata?.subject) {
            groupMetadataCache.set(groupJid, metadata);
            persistGroupMetadataSoon();
          }
        }
        const member = metadata?.participants?.find(
          (p) => String(p.id || "").split("@")[0].split(":")[0] === rawLid ||
                 String(p.lid || "").split("@")[0].split(":")[0] === rawLid
        );
        const num = cleanPhone(member?.phoneNumber || member?.id);
        if (num && !isLid(num)) return num;
      }
    } catch (e) {}
  }

  // חילוץ מספר טלפון מתוך תוכן ההודעה (אם פורסם wa.me או מספר 05X-XXXXXXX של הסדרן)
  if (rideText) {
    const extracted = extractPhoneFromText(rideText);
    if (extracted) {
      return extracted;
    }
  }

  return "זמין בקבוצה";
}

function describeMode(state) {
  if (!state) return "";
  if (state.mode === "internal") return `נסיעות פנימיות בתוך ${state.origin} בלבד`;
  if (state.mode === "city_all" || state.mode === "reduce") return `נסיעות בתוך ומחוץ ל-${state.origin}`;
  if (state.mode === "route") return `רק נסיעות מ-${state.origin} ל-${state.destination}`;
  if (state.mode === "to") return `כל נסיעה ל-${state.destination}, לא משנה מאיפה`;
  if (state.mode === "near" && state.live) return `כל נסיעה שהאיסוף שלה עד ${state.radiusKm} ק"מ מהמקום שבו אתה נמצא, לכל יעד`;
  if (state.mode === "near") return `כל נסיעה שהאיסוף שלה עד ${state.radiusKm} ק"מ מ${state.place}, לכל יעד`;
  return `נסיעות מ-${state.origin}`;
}

// הכרטיס עם כפתור ההעתקה, ואחריו הקוד לבד (להעתקה בלחיצה ארוכה במכשיר שלא מציג כפתורים)
export async function sendPairingCodeMessages(sock, jid, code, options = {}) {
  await sendCard(sock, jid, ui.pairingCodeCard(code, options));
  await sock.sendMessage(jid, { text: code });
}

// הודעה אחת כשהקוד פג: כשוואטסאפ סוגר את הצימוד, ובגיבוי אחרי 6 דקות
const pairingReminders = new Map(); // phone -> { sock, jid, timer }
const PAIRING_CODE_TTL_MS = 6 * 60 * 1000;

export function schedulePairingReminder(sock, jid, phone) {
  const clean = cleanPhone(phone);
  if (!clean) return;
  cancelPairingReminder(clean);
  const timer = setTimeout(() => notifyPairingExpired(clean), PAIRING_CODE_TTL_MS);
  timer.unref?.();
  pairingReminders.set(clean, { sock, jid, timer });
}

// כמה קודים פגו לנהג בלי שהתחבר (בשעתיים האחרונות) - כדי לעזור לו, ולהודיע למנהל כשהוא נתקע
const pairingFailures = new Map(); // phone -> [time, ...]
const PAIRING_FAIL_WINDOW_MS = 2 * 60 * 60 * 1000;
function notePairingFailure(phone) {
  const now = Date.now();
  const list = (pairingFailures.get(phone) || []).filter((t) => now - t < PAIRING_FAIL_WINDOW_MS);
  list.push(now);
  pairingFailures.set(phone, list);
  return list.length;
}

// הודעה עדינה למנהל כשנהג נתקע בחיבור: לכל נהג לכל היותר פעם ב-6 שעות, עם מה להסביר לו
const adminPairingAlerts = new Map(); // phone -> time
const ADMIN_PAIRING_ALERT_GAP_MS = 6 * 60 * 60 * 1000;
export async function notifyAdminPairingTrouble(phone, what, tip) {
  const clean = cleanPhone(phone);
  if (!clean) return false;
  const last = adminPairingAlerts.get(clean) || 0;
  if (Date.now() - last < ADMIN_PAIRING_ALERT_GAP_MS) return false;
  const mainSock = getMainBotSock();
  if (!mainSock || !getMainBotStatus().connected) return false;
  const adminPhone = cleanPhone(loadUsersData().adminPhone || "");
  if (!adminPhone || adminPhone === clean) return false;
  adminPairingAlerts.set(clean, Date.now());
  const text =
    `🔧 *נהג מתקשה לחבר וואטסאפ*\n\n` +
    `👤 ${driverName(clean)} (0${clean.slice(3)})\n` +
    `❗ ${what}\n\n` +
    `💬 *מה להגיד לו:*\n${tip}\n\n` +
    `_הודעה כזו על אותו נהג תגיע לכל היותר פעם ב-6 שעות._`;
  try {
    await mainSock.sendMessage(`${adminPhone}@s.whatsapp.net`, { text });
    console.log(`📢 [צימוד ${ilTime()}] נשלחה למנהל הודעה על קושי בחיבור של ...${clean.slice(-4)}: ${what}`);
    return true;
  } catch (e) {
    adminPairingAlerts.delete(clean);
    console.log(`שגיאה בשליחת הודעת קושי בחיבור למנהל: ${e.message}`);
    return false;
  }
}

const TIP_ENTER_FAST =
  "לבקש קוד אחד בלבד (\"חבר אותי\"), ולהזין אותו מיד: וואטסאפ ← מכשירים מקושרים ← קישור מכשיר ← קישור באמצעות מספר טלפון. לא לבקש קוד נוסף באמצע. אם עדיין לא עובד, לחבר אותו בברקוד מהאתר.";

async function notifyPairingExpired(phone, { entered = false } = {}) {
  const clean = cleanPhone(phone);
  const pending = pairingReminders.get(clean);
  const state = getDriverLinkState(clean);
  if (state === "connected" || state === "reconnecting") {
    cancelPairingReminder(clean);
    return;
  }
  // בלי קוד ששלחנו לנהג (למשל ברקוד מהאתר שלא נסרק) אין מה לספור או להודיע
  if (!pending && !entered) return;
  const attempts = notePairingFailure(clean);
  console.log(`⌛ [צימוד ${ilTime()} ...${clean.slice(-4)}] ${entered ? "הקוד הוזן אבל החיבור לא הושלם" : "הקוד פג בלי שהוזן"} (ניסיון ${attempts} בשעתיים האחרונות)`);
  if (entered) {
    await notifyAdminPairingTrouble(clean, "הזין את הקוד בטלפון, אבל וואטסאפ לא השלים את החיבור.",
      "לבקש קוד חדש ולהזין מיד. לוודא שוואטסאפ מעודכן ושאין כבר 4 מכשירים מקושרים. אם חוזר, לחבר בברקוד מהאתר.");
  } else if (attempts >= 3) {
    await notifyAdminPairingTrouble(clean, `${attempts} קודי חיבור פגו בשעתיים האחרונות בלי שהוזנו בזמן.`, TIP_ENTER_FAST);
  }
  if (!pending) return;
  cancelPairingReminder(clean);
  try {
    await sendCard(getMainBotSock() || pending.sock, pending.jid, ui.pairingExpiredCard({ attempts, entered }));
  } catch (e) {
    console.log(`שגיאה בשליחת הודעת קוד שפג ל-${clean}:`, e.message);
  }
}

export function cancelPairingReminder(phone) {
  const clean = cleanPhone(phone);
  const pending = pairingReminders.get(clean);
  if (!pending) return;
  clearTimeout(pending.timer);
  pairingReminders.delete(clean);
}

// קובץ מעקב קבוע לדיסק - שולחים התראת חיבור למנהל והודעת ברכה לנהג אך ורק פעם אחת בהתחברות הראשונית בלבד!
// מונע לחלוטין כל הודעה חוזרת בעת התעוררות שרת, PM2 restart, או התחברות סוקט מחדש.
const ONBOARDING_ALERTS_FILE = new URL("./onboarding-alerts.json", import.meta.url);
const onboardingAlertsSent = new Map(); // cleanPhone -> { adminAlertSent: boolean, driverWelcomeSent: boolean, completedAt: string }

try {
  if (fs.existsSync(ONBOARDING_ALERTS_FILE)) {
    const saved = JSON.parse(fs.readFileSync(ONBOARDING_ALERTS_FILE, "utf8"));
    for (const [p, obj] of Object.entries(saved || {})) {
      onboardingAlertsSent.set(cleanPhone(p), obj);
    }
  }
} catch (e) {
  console.error("שגיאה בקריאת onboarding-alerts.json:", e.message);
}

function persistOnboardingAlerts() {
  try {
    const obj = {};
    for (const [p, val] of onboardingAlertsSent.entries()) {
      obj[p] = val;
    }
    fs.writeFileSync(ONBOARDING_ALERTS_FILE, JSON.stringify(obj, null, 2), "utf8");
  } catch (e) {
    console.error("שגיאה בשמירת onboarding-alerts.json:", e.message);
  }
}

// התראה למנהל המערכת (0515157166) כאשר נהג חיבר בהצלחה את חשבון הוואטסאפ שלו (אך ורק בהתחברות הראשונית!)
export async function notifyAdminOnDriverConnected(driverPhone) {
  const clean = cleanPhone(driverPhone);
  if (!clean) return;

  // אם המנהל כבר קיבל התראה על נהג זה בעבר - לא שולחים שוב לעולם!
  const record = onboardingAlertsSent.get(clean) || {};
  if (record.adminAlertSent) {
    return;
  }

  const mainSock = getMainBotSock();
  if (!mainSock || !getMainBotStatus().connected) return;

  const usersData = loadUsersData();
  const adminPhone = cleanPhone(usersData.adminPhone || "972515157166");

  if (!adminPhone || clean === adminPhone) return;

  const user = (usersData.approvedUsers || []).find((u) => cleanPhone(u.phone) === clean);
  const name = user?.name || "נהג חדש";

  const adminMsg = `🎉 *התחברות נהג חדש בוואטסאפ!*\n\n` +
    `👤 *נהג:* ${name} (${clean})\n` +
    `✅ חיבר בהצלחה את חשבון הוואטסאפ שלו למערכת!\n\n` +
    `🚕 הבוט סורק כעת נסיעות מכל קבוצות הנסיעות שלו בזמן אמת.`;

  try {
    await mainSock.sendMessage(`${adminPhone}@s.whatsapp.net`, { text: adminMsg });
    console.log(`📢 נשלחה התראה ראשונית חד-פעמית למנהל (${adminPhone}) על התחברות נהג ${clean}`);
    record.adminAlertSent = true;
    record.completedAt = new Date().toISOString();
    onboardingAlertsSent.set(clean, record);
    persistOnboardingAlerts();
  } catch (e) {
    console.error(`שגיאה בשליחת התראת התחברות למנהל:`, e.message);
  }
}

// הודעת ברכה והדרכה לנהג ברגע שהוואטסאפ שלו מתחבר בהצלחה (אך ורק פעם אחת בהתחברות הראשונית!)
export async function notifyDriverWelcomeOnConnected(driverPhone) {
  const clean = cleanPhone(driverPhone);
  if (!clean) return;

  const record = onboardingAlertsSent.get(clean) || {};

  const mainSock = getMainBotSock();
  if (!mainSock || !getMainBotStatus().connected) return;

  try {
    const jid = getDestinationJid(clean);
    // נקרא רק אחרי צימוד חדש (לא בהפעלה מחדש): ברכה מלאה פעם אחת, ובצימוד חוזר אישור קצר
    await sendCard(mainSock, jid, record.driverWelcomeSent ? ui.reconnectedCard() : ui.welcomeCard({ approved: isUserApproved(clean) }));
    console.log(`📢 נשלחה הודעת ברכה ראשונית חד-פעמית לנהג ${clean}`);
    record.driverWelcomeSent = true;
    record.completedAt = new Date().toISOString();
    onboardingAlertsSent.set(clean, record);
    persistOnboardingAlerts();
  } catch (e) {
    console.error(`שגיאה בשליחת הודעת ברכה לנהג ${clean}:`, e.message);
  }
}

// שליחת מדבקת בוט מבולבל + הודעת הבהרה כאשר נשלחה אות סתמית או הודעה לא מובנת
export async function sendConfusedStickerAndMessage(sock, jid, senderPhone) {
  const now = Date.now();
  const lastTime = lastConfusedStickerSent.get(senderPhone) || 0;
  if (now - lastTime < 3000) {
    return; // מניעת ספאם/הפצצת מדבקות (cooldown של 3 שניות)
  }
  lastConfusedStickerSent.set(senderPhone, now);

  // 1. שליחת המדבקה השקופה ללא רקע (ללא ציטוט הודעה קודמת)
  await sendSticker(sock, jid, STICKER_WEBP_PATH);

  // 2. הודעה ברורה וקולעת מתחת למדבקה (ללא ציטוט)
  await sendCard(sock, jid, ui.notUnderstoodCard({ search: getUserSearch(senderPhone) }));
}

// טיפול בשינוי סטטוס חיבור של הבוט הראשי
export function handleMainBotStatusChange(status) {
  console.log(`[בוט ראשי] סטטוס חיבור: ${status?.connected ? "מחובר ✅" : "מנותק ❌"}`);
}

// טיפול בשינוי סטטוס סשן נהג - מסונן לחלוטין כנגד התעוררות שרת, שחזור סשנים והתחברויות חוזרות
export async function handleDriverStatusChange(driverPhone, sessionObj) {
  // הטלפון של הנהג הסיר את המכשיר המקושר (401): מודיעים לנהג פעם אחת איך להתחבר מחדש
  if (sessionObj?.status === "qr_expired") {
    await notifyPairingExpired(driverPhone, { entered: Boolean(sessionObj.pairingEntered) });
    return;
  }
  const alertKey = cleanPhone(driverPhone);
  const alerts = onboardingAlertsSent.get(alertKey) || {};
  if (sessionObj?.status === "logged_out") {
    // נשמר בדיסק: אובייקט הסשן נוצר מחדש בכל עלייה, ובלי זה ההודעה נשלחה שוב בכל עדכון
    if (alerts.loggedOutNotified || sessionObj.loggedOutNotified) return;
    sessionObj.loggedOutNotified = true;
    recordEvent("system", `⚠️ הוואטסאפ של נהג ${driverPhone} הוסר מהמכשירים המקושרים בטלפון`);
    const mainSock = getMainBotSock();
    if (mainSock && getMainBotStatus().connected) {
      try {
        await sendCard(mainSock, getDestinationJid(driverPhone), ui.loggedOutCard());
        alerts.loggedOutNotified = true;
        onboardingAlertsSent.set(alertKey, alerts);
        persistOnboardingAlerts();
      } catch (e) {
        console.error(`שליחת הודעת ניתוק לנהג ${driverPhone} נכשלה:`, e.message);
      }
    }
    return;
  }
  if (sessionObj?.status === "connected") {
    if (alerts.loggedOutNotified) {
      delete alerts.loggedOutNotified;
      persistOnboardingAlerts();
    }
    cancelPairingReminder(driverPhone);
    pairingFailures.delete(cleanPhone(driverPhone));
    if (sessionObj.accountMismatch) {
      notifyAdminPairingTrouble(driverPhone, `חובר בברקוד חשבון וואטסאפ של מספר אחר (0${String(sessionObj.accountMismatch).slice(3)}), לא של הנהג.`,
        "כנראה הברקוד נסרק מטלפון אחר. לנתק את המכשיר המקושר בטלפון ההוא, ולסרוק שוב מהטלפון של הנהג עצמו.").catch(() => {});
    }

    // טעינת כל שמות הקבוצות של הנהג ברקע לזיכרון ולדיסק בהשהיה של 6 שניות (כדי לתת לחיבור הוואטסאפ להתייצב מלא)
    setTimeout(() => {
      if (sessionObj?.sock?.groupFetchAllParticipating && sessionObj?.status === "connected") {
        sessionObj.sock.groupFetchAllParticipating()
          .then((groups) => {
            if (groups && typeof groups === "object") {
              let count = 0;
              for (const [gJid, meta] of Object.entries(groups)) {
                if (meta?.subject) {
                  groupMetadataCache.set(gJid, meta);
                  count++;
                }
              }
              if (count > 0) {
                persistGroupMetadataSoon();
                console.log(`[Group Cache] נטענו ${count} קבוצות מראש עבור נהג ${driverPhone}`);
              }
            }
          })
          .catch((err) => {
            console.log(`[Group Cache] טעינת קבוצות מקדימה עבור ${driverPhone}: ${err?.message || err}`);
          });
      }
    }, 6000);

    // אם מדובר בסשן שנשמר על הדיסק ושוחזר בהפעלת השרת, או התעוררות/התחברות מחדש - אין עניין לשלוח שום הודעה!
    if (sessionObj.isRestoredSession || !sessionObj.isInitialPairing) {
      return;
    }

    // נשלח אך ורק בהתחברות הראשונית (הפונקציות עצמן בודקות שוב את הרישום הקבוע בדיסק)
    await notifyAdminOnDriverConnected(driverPhone);
    await notifyDriverWelcomeOnConnected(driverPhone);
  }
}

// ==========================================
// טיפול בהודעות הנכנסות (בוט ראשי וסשנים של נהגים)
// ==========================================
async function handleIncomingMessage(sock, upsert, sessionContext) {
  const { messages } = upsert;
  if (!messages || !messages.length) return;
  if (!sessionContext.isMainBot && sessionContext.driverPhone) {
    // אבחון צ'אטים באפליקציה: הודעה פרטית נכנסת לנהג - פוענחה? (stub 2 = וואטסאפ לא הצליח לפענח)
    for (const m of messages) {
      const rj = String(m?.key?.remoteJid || "");
      if (m?.key?.fromMe || !(rj.endsWith("@s.whatsapp.net") || rj.endsWith("@lid"))) continue;
      console.log(`💬 [נהג ${sessionContext.driverPhone}] הודעה פרטית נכנסת (${upsert.type}): ${m.message ? "פוענחה" : `לא פוענחה (stub ${m.messageStubType ?? "?"} ${String(m.messageStubParameters?.[0] || "").slice(0, 40)})`}`);
    }
    driverApp.ingestChats(sock, upsert, sessionContext.driverPhone);
    // אבחון קבוצות לכל נהג: כמה הודעות קבוצה הגיעו, כמה לא פוענחו, כמה באיחור (סיכום כל 10 דקות)
    for (const m of messages) {
      if (!String(m?.key?.remoteJid || "").endsWith("@g.us")) continue;
      const g = groupDiag(sessionContext.driverPhone);
      g.total++;
      const failKey = `${sessionContext.driverPhone}|${m.key?.id}`;
      if (!m.message) {
        g.undecrypted++;
        g.lastStub = `${m.messageStubType ?? "?"} ${String(m.messageStubParameters?.[0] || "").slice(0, 40)}`;
        // וואטסאפ מבקש מהשולח לשלוח שוב; בודקים אם ההודעה חוזרת מפוענחת (כלומר לא הלכה לאיבוד)
        if (m.key?.id) {
          undecryptedGroupIds.set(failKey, Date.now());
          if (undecryptedGroupIds.size > 20000) undecryptedGroupIds.delete(undecryptedGroupIds.keys().next().value);
        }
      } else {
        if (undecryptedGroupIds.has(failKey)) {
          g.recovered = (g.recovered || 0) + 1;
          m.__recoveredAfterRetry = true; // הודעה שהשולח שלח שוב אחרי כישלון פענוח - לא ישנה, רק התעכבה
          g.recoverSec = Math.max(g.recoverSec || 0, Math.round((Date.now() - undecryptedGroupIds.get(failKey)) / 1000));
          undecryptedGroupIds.delete(failKey);
        }
        if (isStaleMessage(m, true)) g.stale++;
      }
    }
  }

  for (const m of messages) {
    // 0. טיפול בתגובות אימוג'י (דיסלייק 👎 על הודעות הבוט להעברה לקבוצת התיקונים)
    if (m.message?.reactionMessage) {
      const rm = m.message.reactionMessage;
      await handleReaction(sock, [{
        key: m.key,
        reaction: {
          key: rm.key,
          text: rm.text,
          senderTimestampMs: rm.senderTimestampMs
        }
      }], sessionContext);
      continue;
    }

    const jid = m.key.remoteJid;
    if (!jid) continue;

    // התעלמות מסטטוסים, רשימות תפוצה וערוצים
    if (isIgnorableJid(jid)) continue;

    const isGroup = jid.endsWith("@g.us");

    // בצ'אט פרטי (1 על 1): התעלמות מהודעות יוצאות של הבוט עצמו למניעת לולאות מענה עצמי
    if (m.key.fromMe && !isGroup) continue;

    // הודעות שהגיעו באיחור (אחרי ניתוק / אתחול): קבוצה מעל 3 דקות, פרטי מעל 15. לא שולחים מהן נסיעות
    // הודעה שחזרה מפוענחת אחרי בקשת שליחה חוזרת מקבלת עד 10 דקות (היא נשלחה בזמן, רק הפענוח התעכב)
    if (isStaleMessage(m, isGroup) && !(m.__recoveredAfterRetry && messageAgeSec(m) < 10 * 60)) {
      noteStaleSkipped();
      continue;
    }

    // 0.5. סיכת מיקום מהנהג בפרטי לבוט: נשמרת (ל"מרחק" ול"סביבי"), והבוט מציע חיפוש סביבה.
    // הטיפול אחרי זיהוי המספר האמיתי של הנהג (סיכה ממספר מוסתר), בחלק של ההודעות הפרטיות
    const locMsg = m.message?.locationMessage || m.message?.liveLocationMessage;
    const pinned = locMsg && !isGroup && sessionContext.isMainBot && Number.isFinite(locMsg.degreesLatitude) && Number.isFinite(locMsg.degreesLongitude)
      ? { lat: locMsg.degreesLatitude, lng: locMsg.degreesLongitude }
      : null;

    const text = pinned ? "" : extractMessageText(m);
    // תמונה בפרטי לבוט הראשי (אולי צילום של תשלום מנוי): ממשיכה גם בלי כיתוב
    const privateImage = !isGroup && sessionContext.isMainBot && !m.key.fromMe && Boolean(unwrapMessage(m.message)?.imageMessage);
    // תמונה / קובץ בפרטי בוואטסאפ של נהג, ממי שחייב לו עמלה מהפצה: כנראה אישור העברה. הודעה מיוחדת לנהג בבוט
    if (!isGroup && !sessionContext.isMainBot && sessionContext.driverPhone && !m.key.fromMe) {
      const inner = unwrapMessage(m.message);
      const kind = inner?.imageMessage ? "תמונה" : inner?.documentMessage || inner?.documentWithCaptionMessage ? "קובץ" : "";
      if (kind) {
        try {
          await noteFeeReceipt(sock, m, jid, kind, cleanPhone(sessionContext.driverPhone));
        } catch (err) {
          recordError("fee_receipt", err);
        }
      }
    }
    if (!text && !privateImage && !pinned) continue;
    // "העברתי" / "שלחתי בביט" / קישור תשלום, בפרטי ממי שחייב לנהג עמלה: אותה הודעה מיוחדת
    if (text && looksLikePayment(text) && !isGroup && !sessionContext.isMainBot && sessionContext.driverPhone && !m.key.fromMe) {
      try {
        await noteFeeReceipt(sock, m, jid, "הודעה", cleanPhone(sessionContext.driverPhone), text);
      } catch (err) {
        recordError("fee_receipt", err);
      }
    }
    // הודעה פרטית לנהג על נסיעה שהפיץ ("השב בפרטי", או "ת" בפרטי): מגיעה אליו כמבקש
    if (!isGroup && !sessionContext.isMainBot && sessionContext.driverPhone && !m.key.fromMe) {
      try {
        await notePrivatePublishReply(sock, m, jid, text, cleanPhone(sessionContext.driverPhone));
      } catch (err) {
        recordError("publish_private", err);
      }
    }
    // צ'אט AI של המנהל: זיהוי לפי jid מדויק בלבד, לפני כל מיפוי LID. העבודה רצה ברקע
    if (!isGroup && sessionContext.isMainBot && !m.key.fromMe && text) {
      const adminSend = (t) => (getMainBotSock() || sock).sendMessage(jid, { text: t });
      adminSend.remove = (k) => (getMainBotSock() || sock).sendMessage(jid, { delete: k });
      adminSend.buttons = (t, labels) => sendCard(getMainBotSock() || sock, jid, { text: t, buttons: labels.map((l) => ({ id: l, text: l })) });
      if (adminClaude.maybeHandle({ key: m.key, text, send: adminSend })) continue;
      if (adminAi.maybeHandle({ key: m.key, text, send: (t) => (getMainBotSock() || sock).sendMessage(jid, { text: t }) })) continue;
    }
    // קבוצת התיקונים: Claude עונה רק למנהל (המספרים המורשים). תגובה להודעה (למשל דיווח 👎) מגיעה עם ההודעה המצוטטת
    if (isGroup && jid === BUG_REPORT_GROUP_JID && sessionContext.isMainBot && !m.key.fromMe && text) {
      const quotedMsg = unwrapMessage(m.message)?.extendedTextMessage?.contextInfo?.quotedMessage;
      const quoted = quotedMsg ? extractMessageText({ message: quotedMsg }) : "";
      const groupSend = (t) => (getMainBotSock() || sock).sendMessage(jid, { text: t });
      groupSend.remove = (k) => (getMainBotSock() || sock).sendMessage(jid, { delete: k });
      groupSend.buttons = (t, labels) => sendCard(getMainBotSock() || sock, jid, { text: t, buttons: labels.map((l) => ({ id: l, text: l })) });
      if (adminClaude.isGroupSender(m.key) && await handleDailySearchAnswer(text, groupSend)) continue;
      if (adminClaude.maybeHandleGroup({ key: m.key, jid, text, quoted, send: groupSend })) continue;
    }
    // אישור הצ'אטים של האפליקציה מטופל בסשן של הנהג. הבוט לא עונה עליו
    if (!isGroup && sessionContext.isMainBot && CONFIRM_RE.test(text.trim())) continue;

    // בקבוצה: התעלמות מהודעות תפיסה של הבוט עצמו אך מתן אפשרות לסריקת הודעות נסיעה שנשלחו לבדיקה
    if (m.key.fromMe && isGroup) {
      const rawTrim = text.trim();
      if (rawTrim === "ת" || rawTrim === "תן" || rawTrim === "אני" || rawTrim.startsWith("תפוס") || rawTrim.length < 4) {
        continue;
      }
    }

    const pushName = m.pushName || "משתמש";

    // ----------------------------------------------------
    // חלק א': הודעות פרטיות מול הבוט הראשי (פניות משתמשים וניהול)
    // ----------------------------------------------------
    if (!isGroup && sessionContext.isMainBot) {
      const usersData = loadUsersData();
      let senderPhone = cleanPhone(jid);
      const isSenderLid = isLid(jid) || isLid(senderPhone);

      // 1. זיהוי שקט של מספר אמיתי מתוך מזהה LID
      if (isSenderLid) {
        let detectedPhone = null;
        const key = m.key || {};
        for (const candidate of [
          key.remoteJidAlt,
          key.participantAlt,
          key.participantPN,
          key.senderPn,
          key.senderPN,
          m.participant,
          m.message?.extendedTextMessage?.contextInfo?.participantPn,
          m.message?.extendedTextMessage?.contextInfo?.senderPn,
        ]) {
          if (!candidate) continue;
          const cPhone = cleanPhone(candidate);
          if (cPhone && cPhone.length >= 9 && cPhone.length <= 12 && !isLid(candidate) && !isLid(cPhone)) {
            detectedPhone = cPhone;
            break;
          }
        }

        if (!detectedPhone) {
          try {
            const rawLid = jid.endsWith("@lid") ? jid : `${cleanPhone(jid)}@lid`;
            const pnFromLid = await sock.signalRepository?.lidMapping?.getPNForLID(rawLid);
            const num = cleanPhone(pnFromLid);
            if (num && !isLid(num) && num.length >= 9 && num.length <= 12) detectedPhone = num;
          } catch (e) {}
        }

        // אם המשתמש שלח בהודעה את מספר הטלפון שלו (למשל: "0521234567")
        if (!detectedPhone) {
          const directPhoneMatch = text.trim().match(/^(?:05\d-?\d{7}|9725\d{8})$/);
          if (directPhoneMatch) {
            const num = cleanPhone(directPhoneMatch[0]);
            // אסור למפות מספר שהוקלד למספר שכבר רשום (מנהל, נהג או ממתין): כל אחד יכול להקליד אותו ולהתחזות
            if (num && isRegisteredPhone(num)) {
              console.warn(`⚠️ [זיהוי LID]: ניסיון לזהות LID כמספר רשום לפי טקסט. נחסם.`);
              recordEvent("system", `⚠️ נחסם ניסיון להתחזות למספר רשום דרך הקלדה (LID ${String(jid).slice(-6)})`);
              await sock.sendMessage(jid, { text: "המספר הזה כבר רשום במערכת. שלח את ההודעה מהוואטסאפ של המספר עצמו, או פנה למנהל." });
              continue;
            } else if (num && num.length >= 9 && num.length <= 12) {
              detectedPhone = num;
              console.log(`📱 [זיהוי LID]: משתמש סיפק בעצמו מספר טלפון בהודעה: ${num}`);
            }
          }
        }

        if (detectedPhone) {
          registerLidMapping(jid, detectedPhone);
          senderPhone = detectedPhone;
        }
      }

      const isAdmin = isUserAdmin(senderPhone);
      const isApproved = isUserApproved(senderPhone);
      const norm = normalizeText(text);
      if (!isLid(senderPhone)) statusTracker.addContact(senderPhone, pushName);

      // פקודה שכובתה בעורך הבוט באתר: הנהג מקבל הודעה קצרה במקום הפעולה (המנהל תמיד יכול להשתמש בה)
      if (text && !isAdmin && (isCommandDisabled(text) || isCommandDisabled(norm))) {
        console.log(`[פקודה כבויה ${senderPhone}] "${text.slice(0, 40)}"`);
        await sendCard(sock, jid, { text: disabledReplyText(), buttons: [{ id: "תפריט", text: "📋 תפריט" }] });
        continue;
      }

      // תמונה מנהג: צילום של תשלום מנוי עובר למנהל עם אישור / דחייה. תמונה אחרת בלי כיתוב לא עושה כלום
      if (privateImage) {
        if (isApproved && !isAdmin && (await handlePaymentImage(sock, m, jid, senderPhone, pushName))) continue;
        if (!text) continue;
      }

      // בדיקת כפתורים / בחירת פורמט (מנהל ונהגים מאושרים)
      if (isAdmin || isApproved) {
        if (norm === "בדיקת כפתורים" || norm === "בדיקה כפתורים") {
          const sent = await sendInteractiveTest(sock, jid);
          recordEvent("command", `בדיקת כפתורים נשלחה ל-${senderPhone} (פורמטים: ${sent.join(", ") || "אף אחד"})`);
          await sock.sendMessage(jid, {
            text:
              `📋 פורמט פעיל כרגע: *${getInteractiveVariant()}*\n\n` +
              (isAdmin
                ? "לחיצה על *✅ עובד* בגרסה שמוצגת תפעיל אותה לכולם.\nלביטול הכפתורים (טקסט בלבד): שלח *כפתורים כבוי*"
                : "לחץ על *✅ עובד* בגרסה שמוצגת אצלך - המנהל יקבל את התוצאה."),
          });
          continue;
        }
        const worksMatch = text.trim().match(/^כפתורים עובדים\s+([A-Da-d])$/);
        if (worksMatch) {
          const v = worksMatch[1].toUpperCase();
          console.log(`🔘 [בדיקת כפתורים] ${senderPhone} לחץ: פורמט ${v} מוצג ועובד`);
          recordEvent("command", `בדיקת כפתורים: ${senderPhone} אישר שפורמט ${v} עובד`);
          if (isAdmin) {
            setInteractiveVariant(v);
            await sock.sendMessage(jid, { text: `✅ פורמט *${v}* הופעל! מעכשיו *תפריט* נשלח עם תפריט נפתח וכפתורים.\n(${INTERACTIVE_VARIANTS[v].label})\n\nהפקודות בהקלדה ממשיכות לעבוד כרגיל.\nלביטול: *כפתורים כבוי*` });
          } else {
            await sock.sendMessage(jid, { text: `✅ תודה! קיבלתי שפורמט *${v}* עובד אצלך.` });
          }
          continue;
        }
        if (isAdmin) {
          const setMatch = text.trim().match(/^כפתורים\s+(כבוי|off|[A-Da-d])$/i);
          if (setMatch) {
            const v = setInteractiveVariant(setMatch[1]);
            await sock.sendMessage(jid, { text: v === "off" ? "⏸️ הכפתורים כובו - התפריט יישלח כטקסט בלבד." : `✅ פורמט כפתורים *${v}* הופעל.` });
            continue;
          }
        }
      }

      // 2. מספר המנהל משמש לניהול בלבד
      if (isAdmin) {
        // מנויים: אשר / דחה תשלום, שולם, הארך, פטור, חינם, תזכורת, מנויים, חיוב פועל / כבוי
        if (await handleBillingAdminCommand(sock, jid, m, text, norm, senderPhone)) continue;
        // פניות של נהגים: "ענה 1001 <תשובה>", "סגור פנייה 1001", "פניות", או תשובה בציטוט להודעת הפנייה
        if (await handleSupportAdminCommand(sock, jid, m, text, norm)) continue;

        // אישור שקט ללא שליחת הודעה לנהג: "אשר ללא 0556706325", "אשר שקט 0556706325", "אשר ללא הודעה 0556706325"
        const silentApproveMatch = text.match(/^(?:אשר\s+ללא(?:\s+הודעה)?|אשר\s+שקט)\s+([0-9+\s-]+)$/);
        if (silentApproveMatch) {
          const targetPhone = cleanPhone(silentApproveMatch[1]);
          approveUser(targetPhone);
          await sock.sendMessage(jid, { text: `✅ המשתמש *${targetPhone}* אושר בהצלחה במערכת (במצב שקט)!\n🔇 לא נשלחה שום הודעה לוואטסאפ של הנהג.` }, { quoted: m });
          recordEvent("command", `מנהל אישר משתמש במצב שקט (ללא הודעה לנהג): ${targetPhone}`);
          continue;
        }

        const approveMatch = text.match(/^(?:אשר|אשר משתמש)\s+([0-9+\s-]+)$/);
        if (approveMatch) {
          const targetPhone = cleanPhone(approveMatch[1]);
          approveUser(targetPhone);
          await sock.sendMessage(jid, { text: `✅ המשתמש *${targetPhone}* אושר בהצלחה במערכת!` }, { quoted: m });
          recordEvent("command", `מנהל אישר משתמש: ${targetPhone}`);
          await sendApprovalAndOnboarding(targetPhone, "נהג");
          continue;
        }

        const rejectMatch = text.match(/^(?:דחה|דחה משתמש)\s+([0-9+\s-]+)$/);
        if (rejectMatch) {
          const targetPhone = cleanPhone(rejectMatch[1]);
          rejectUser(targetPhone);
          await sock.sendMessage(jid, { text: `❌ המשתמש *${targetPhone}* נדחה ונמחק מרשימת הממתינים.` }, { quoted: m });
          recordEvent("command", `מנהל דחה משתמש: ${targetPhone}`);
          continue;
        }

        const sendGuideMatch = text.match(/^(?:שלח\s+מדריך|מדריך|שלח\s+הדרכה|הדרכה|אישור|חבר)\s+([0-9+\s-]+)$/);
        if (sendGuideMatch) {
          const targetPhone = cleanPhone(sendGuideMatch[1]);
          await sendApprovalAndOnboarding(targetPhone, "נהג");
          await sock.sendMessage(jid, { text: `✅ נשלחה הודעת אישור ומדריך חיבור ווב לנהג *${targetPhone}*!` }, { quoted: m });
          recordEvent("command", `מנהל שלח מדריך חיבור חוזר לנהג: ${targetPhone}`);
          continue;
        }

        const updateMatch = text.match(/^(?:עדכן|החלף)\s+([0-9+\s-]+)\s+(?:ל|אל)\s+([0-9+\s-]+)$/);
        if (updateMatch) {
          const oldNum = cleanPhone(updateMatch[1]);
          const newNum = cleanPhone(updateMatch[2]);
          updateUserPhone(oldNum, newNum);
          await sock.sendMessage(jid, { text: `✅ המספר עודכן בהצלחה מ-*${oldNum}* ל-*${newNum}*!` }, { quoted: m });
          continue;
        }

        if (ui.screenForCommand(norm) === "menu") {
          await sock.sendMessage(jid, {
            text: `🛠️ *תפריט ניהול מערכת*\n\nפקודות זמינות למנהל:\n• *אשר 0501234567* ⬅️ אישור נהג חדש ושליחת מדריך\n• *דחה 0501234567* ⬅️ דחיית בקשת הצטרפות\n• *שלח מדריך 0501234567* ⬅️ שליחה חוזרת של הודעת אישור ומדריך חיבור ווב\n• *עדכן 0501234567 ל 0507654321* ⬅️ עדכון מספר טלפון של נהג\n• *בדיקת כפתורים* ⬅️ בדיקה ובחירה של פורמט הכפתורים\n• *כפתורים כבוי* ⬅️ מעבר לטקסט בלבד\n\n💳 *מנויים:*\n• *מנויים* ⬅️ מצב כללי ותשלומים שמחכים\n• *מנוי 0501234567* ⬅️ המנוי של נהג\n• *שולם 0501234567* (אפשר גם סכום) ⬅️ רישום תשלום והארכה בחודש\n• *הארך 0501234567 10* ⬅️ עוד 10 ימים\n• *פטור / חינם 0501234567*\n• *תזכורת 0501234567* ⬅️ שליחת פרטי תשלום עכשיו\n• *חיוב פועל* / *חיוב כבוי*`
          }, { quoted: m });
        }
        continue;
      }

      // 3. משתמש שטרם אושר
      if (!isApproved) {
        if (norm === ui.CMD.requestStatus) {
          // לחיצה על כפתור מקבלת מענה גם בתוך 24 שעות הצינון
          const last = recentStatusChecks.get(senderPhone) || 0;
          if (Date.now() - last > 10000) {
            recentStatusChecks.set(senderPhone, Date.now());
            await sendCard(sock, jid, ui.requestPendingCard());
          }
          continue;
        }
        const canReply = canReplyToUnapproved(senderPhone);
        if (!canReply) {
          continue;
        }

        const pending = addPendingUser(senderPhone, pushName);
        recordEvent("system", `בקשת הצטרפות: ${pushName} (${senderPhone})`);

        const isStillLid = isLid(senderPhone);
        await sendCard(sock, jid, ui.awaitingApprovalCard({ name: pushName, needsPhone: isStillLid }));

        const adminClean = cleanPhone(usersData.adminPhone);
        if ((pending?.isNew || (!isStillLid && pending?.wasLid)) && adminClean && adminClean !== senderPhone) {
          await sendCard(sock, `${adminClean}@s.whatsapp.net`, ui.adminJoinRequestCard({ name: pushName, phone: senderPhone, hidden: isStillLid }));
        }
        continue;
      }

      // 4. נהג מאושר
      // מנוי וסיכום שבועי: "מנוי", "שילמתי", "בלי סיכום", "סיכום שבועי"
      if (await handleBillingDriverCommand(sock, jid, senderPhone, norm, pushName)) continue;
      // נוסח משלך: "נוסח התראה" / "נוסח פרסום" ואחריו הנוסח (או "רגיל")
      if (await handleStyleCommand(sock, jid, senderPhone, text)) continue;
      // המנוי הסתיים: במקום כל פקודה אחרת, איך מחדשים (פעם בעשר דקות לכל היותר)
      if (billing.isBlocked(senderPhone)) {
        const last = blockedNoticeAt.get(senderPhone) || 0;
        if (Date.now() - last > 10 * 60 * 1000) {
          blockedNoticeAt.set(senderPhone, Date.now());
          await sendCard(sock, jid, billingCard("expired", senderPhone));
        }
        continue;
      }

      // סיכת מיקום: נשמרת ל"מרחק" ול"סביבי", והבוט מציע חיפוש סביבה בכפתורים
      if (pinned) {
        const loc = rememberLocation(senderPhone, pinned);
        setDriverLocation(senderPhone, { lat: pinned.lat, lng: pinned.lng, label: loc?.label || "המיקום ששלחת" });
        recordEvent("command", `נהג ${senderPhone} שלח מיקום${loc?.label ? ` (ליד ${loc.label})` : ""}`);
        await sendCard(sock, jid, ui.nearPinCard({ place: loc?.label || "" }));
        continue;
      }

      // עמלת הסדרן ("תותים"): הכפתורים אחרי "קיבלתי", "תותים 15%", "בלי תותים", "תותים קבוע 10%", "החודש"
      if (await handleFeeCommand(sock, jid, senderPhone, text)) continue;

      // 4.0 ניווט בתפריטים (זמין לכל נהג מאושר, גם לפני חיבור הוואטסאפ)
      const screen = ui.screenForCommand(norm);
      if (screen) {
        await sendDriverScreen(sock, jid, senderPhone, screen);
        continue;
      }

      const removeByToken = norm.match(/^הסר חיפוש (\d+)$/);
      // מספר סידורי קצר ("הסר חיפוש 2") נשאר לפי מיקום; כפתור שולח מזהה ארוך
      if (removeByToken) {
        const list = getUserSearch(senderPhone).searches;
        const key = removeByToken[1];
        const index = key.length <= 2 ? Number(key) - 1 : list.findIndex((s) => ui.searchToken(s) === key);
        const res = removeUserSearchByIndex(senderPhone, index + 1);
        const title = res.success ? `🗑️ *הוסר:* ${res.removed.displayText}` : "ℹ️ *החיפוש הזה כבר לא פעיל.*";
        await sendCard(sock, jid, ui.searchUpdatedCard({ title, search: res.current }));
        continue;
      }

      // פקודות חיבור וסנכרון טלגרם (דרישת משתמש: רק כשאני מבקש קוד אימות שאני יקבל)
      const isTgRequest = norm === "חבר טלגרם" || norm === "חיבור טלגרם" || norm === "קוד טלגרם" ||
        norm === "קוד לטלגרם" || norm === "טלגרם קוד" || norm === "חבר telegram" ||
        norm === "התחבר לטלגרם" || norm === "חיבור לטלגרם";
      if (isTgRequest) {
        try {
          await sock.sendMessage(jid, {
            text: `⏳ *שולח בקשה רשמית לטלגרם...*\nמפיק קוד אימות לחשבונך (${senderPhone}).\nנא לפתוח עכשיו את אפליקציית טלגרם הרשמית בטלפון שלך.`,
          });
          const reqRes = await requestTelegramCode(senderPhone);
          await sendCard(sock, jid, ui.telegramCodeSentCard());
        } catch (err) {
          await sendCard(sock, jid, ui.telegramErrorCard(`לא ניתן היה לקבל קוד. ${err.message}`));
        }
        continue;
      }

      // אימות קוד טלגרם (תומך ב: "קוד טלגרם 12345", "קוד אימות 12345", "קוד 12345", או 5-6 ספרות כשיש בקשה ממתינה)
      const tgExplicitMatch = norm.match(/^(?:קוד(?:\s*אימות)?(?:\s*טלגרם|\s*tg)?|טלגרם\s*קוד)\s*([0-9]{5,6})$/);
      const isDigitsOnly = /^[0-9]{5,6}$/.test(norm);
      const hasPendingTg = hasPendingTelegramVerification(senderPhone);
      let inputTgCode = null;
      if (tgExplicitMatch) {
        inputTgCode = tgExplicitMatch[1];
      } else if (isDigitsOnly && hasPendingTg) {
        inputTgCode = norm;
      }

      if (inputTgCode) {
        try {
          await sock.sendMessage(jid, { text: `🔐 מאמת קוד טלגרם (${inputTgCode}) מול שרתי טלגרם...` });
          const verifyRes = await verifyTelegramCode(senderPhone, inputTgCode);
          if (verifyRes.need2FA) {
            await sock.sendMessage(jid, {
              text: `🔐 *נדרשת סיסמת אימות דו-שלבי (2FA):*\nבחשבון הטלגרם שלך מוגדרת סיסמה נוספת.\nשלח לכאן עכשיו:\n👉 *סיסמת טלגרם [הסיסמה שלך]*`,
            });
          } else {
            await sendCard(sock, jid, ui.telegramConnectedCard(verifyRes.username, getBotLinkStatus(senderPhone)));
          }
        } catch (err) {
          await sendCard(sock, jid, ui.telegramErrorCard(`הקוד לא התקבל. ${err.message}`));
        }
        continue;
      }

      // סיסמת 2FA בטלגרם
      const tgPassMatch = text.trim().match(/^סיסמ(?:ת|ה)(?:\s*של)?\s*טלגרם\s+(.+)$/i);
      if (tgPassMatch) {
        const tgPass = tgPassMatch[1].trim();
        try {
          await sock.sendMessage(jid, { text: `🔑 מאמת סיסמת אימות דו-שלבי (2FA) בטלגרם...` });
          const verifyRes = await verifyTelegramCode(senderPhone, null, tgPass);
          await sendCard(sock, jid, ui.telegramConnectedCard(verifyRes.username, getBotLinkStatus(senderPhone)));
        } catch (err) {
          await sendCard(sock, jid, ui.telegramErrorCard(`הסיסמה לא התקבלה. ${err.message}`));
        }
        continue;
      }

      // ניתוק / איפוס טלגרם
      const isTgDisconnect = norm === "נתק טלגרם" || norm === "ניתוק טלגרם" || norm === "בטל טלגרם" ||
        norm === "ביטול טלגרם" || norm === "איפוס טלגרם" || norm === "אפס טלגרם" || norm === "מחק טלגרם" ||
        norm === "נתק tg" || norm === "נתק telegram";
      if (isTgDisconnect) {
        try {
          await disconnectTelegram(senderPhone);
          await sendCard(sock, jid, ui.disconnectedTgCard());
        } catch (err) {
          await sock.sendMessage(jid, { text: `⚠️ שגיאה בניתוק טלגרם: ${err.message}` });
        }
        continue;
      }

      // ניתוק / איפוס וואטסאפ
      const isWaDisconnect = norm === "נתק וואטסאפ" || norm === "ניתוק וואטסאפ" || norm === "נתק ווצאפ" ||
        norm === "ניתוק ווצאפ" || norm === "נתק whatsapp" || norm === "איפוס וואטסאפ" || norm === "אפס וואטסאפ";
      if (isWaDisconnect) {
        try {
          await disconnectDriverSession(senderPhone);
          cancelPairingReminder(senderPhone);
          await sendCard(sock, jid, ui.disconnectedWaCard());
        } catch (err) {
          await sock.sendMessage(jid, { text: `⚠️ שגיאה בניתוק וואטסאפ: ${err.message}` });
        }
        continue;
      }

      // 4.1 חיבור הוואטסאפ של הנהג. נהג מקושר שרק מתחבר מחדש ממשיך לעבוד רגיל ולא מקבל קוד חדש.
      const linkState = getDriverLinkState(senderPhone);
      const isLinked = linkState === "connected" || linkState === "reconnecting";
      const connectMatch = norm.match(/^(?:חבר אותי|קוד חדש|חיבור|קוד|ווב)(?: ([0-9 ]{9,15}))?$/);

      if (!isLinked) {
        if (connectMatch) {
          let phoneForPairing = senderPhone;
          const explicit = connectMatch[1] ? cleanPhone(connectMatch[1].replace(/\s+/g, "")) : null;

          if (isLid(senderPhone)) {
            if (!explicit || !/^9725\d{8}$/.test(explicit)) {
              await sendCard(sock, jid, ui.needPhoneCard());
              continue;
            }
            // מספר רשום משויך רק כשוואטסאפ עצמו מוסר אותו, לא לפי מה שהוקלד
            if (isRegisteredPhone(explicit)) {
              recordEvent("system", `⚠️ נחסם ניסיון לחבר מספר רשום מ-LID לא מזוהה (${String(jid).slice(-6)})`);
              await sock.sendMessage(jid, { text: "המספר הזה כבר רשום במערכת. שלח \"חבר אותי\" מהוואטסאפ של המספר עצמו, או פנה למנהל." });
              continue;
            }
            registerLidMapping(jid, explicit);
            phoneForPairing = explicit;
          } else if (explicit && /^9725\d{8}$/.test(explicit)) {
            phoneForPairing = explicit;
          }

          try {
            const hadCode = Boolean(getActivePairingCode(phoneForPairing));
            const pairOpts = { fresh: /^קוד חדש/.test(norm) };
            const code = await requestDriverPairingCode(phoneForPairing, {
              onRideMessage: handleIncomingMessage,
              onReaction: handleReaction,
              onStatusChange: handleDriverStatusChange,
              onEvent: recordEvent,
            }, pairOpts);
            console.log(`🔑 [צימוד ${ilTime()} ...${String(phoneForPairing).slice(-4)}] קוד נשלח לנהג בבוט${isLid(senderPhone) ? " (כתב מ-LID, המספר הוקלד ידנית)" : ""}`);
            await sendPairingCodeMessages(sock, jid, code, { phone: phoneForPairing, replaced: hadCode && !pairOpts.reused });
            if (!pairOpts.reused) schedulePairingReminder(sock, jid, phoneForPairing);
            recordEvent("system", `נוצר קוד חיבור נהג עבור ${phoneForPairing}`);
          } catch (err) {
            if (err.code === "PAIRING_COOLDOWN" && err.activeCode) {
              await sendPairingCodeMessages(sock, jid, err.activeCode, { waitSec: err.waitSec, phone: phoneForPairing });
            } else if (err.code === "PAIRING_COOLDOWN") {
              await sendCard(sock, jid, ui.pairingWaitCard(err.waitSec));
            } else if (err.code === "ALREADY_LINKED") {
              await sendCard(sock, jid, ui.alreadyLinkedCard("reconnecting"));
            } else {
              await sendCard(sock, jid, ui.pairingFailedCard(err.message));
              if (err.code === "PAIRING_RATE_LIMIT" || err.code === "PAIRING_REFUSED") {
                notifyAdminPairingTrouble(phoneForPairing, `וואטסאפ סירב להפיק לו קוד: ${err.message}`,
                  err.code === "PAIRING_RATE_LIMIT"
                    ? "ביקש יותר מדי קודים. לחכות 10-15 דקות בלי לבקש, ואז לבקש קוד אחד ולהזין מיד. או לחבר בברקוד מהאתר."
                    : "לנסות שוב בעוד כמה דקות, או לחבר בברקוד מהאתר.").catch(() => {});
              }
            }
          }
          continue;
        }

        if (isStopCommand(text)) {
          stopUserSearch(senderPhone);
          await sendDriverScreen(sock, jid, senderPhone, "menu");
          continue;
        }

        // כפתור או פקודת חיפוש תמיד מקבלים מענה; שאר ההודעות - פעם ב-30 דקות
        const mustReply = Boolean(extractInteractiveResponse(m.message)) || /^(?:פנוי|פ) /.test(norm);
        const lastPromptTime = recentUnlinkedPrompts.get(senderPhone) || 0;
        const now = Date.now();
        if (mustReply || now - lastPromptTime > 30 * 60 * 1000) {
          recentUnlinkedPrompts.set(senderPhone, now);
          await sendDriverScreen(sock, jid, senderPhone, "menu");
        }
        continue;
      }

      // ==============================================================
      // נהג מאושר שהוואטסאפ שלו מקושר
      // ==============================================================
      if (connectMatch) {
        await sendCard(sock, jid, ui.alreadyLinkedCard(linkState));
        continue;
      }

      // הפצת נסיעה: הפץ / שלח הפצה / המשך / עצור / תן לו / עריכת רשימות
      if (await handlePublishCommand(sock, jid, senderPhone, text, norm)) continue;
      // סדר הקבוצות, מהירות, שינויים והחזרה, חסימת קבוצה, סדרנים מועדפים
      if (await handleListTools(sock, jid, senderPhone, norm, m)) continue;
      // חסימת סדרן / תחנה (גם מהתפריט של התראה על נסיעה)
      if (await handleDispatcherBlock(sock, jid, senderPhone, text, norm, m)) continue;
      // סוג רכב: "בלי מיניק", "רק רכב רגיל", "כל הרכבים", "רכב"
      if (await handleVehicleFilter(sock, jid, senderPhone, norm)) continue;

      // 0. מענה על כפתור תפיסת נסיעה / תגובה "תן" / "ת" על הודעת נסיעה
      const quotedStanzaId =
        m.message?.extendedTextMessage?.contextInfo?.stanzaId ||
        m.message?.buttonsResponseMessage?.contextInfo?.stanzaId ||
        m.message?.templateButtonReplyMessage?.contextInfo?.stanzaId ||
        m.message?.interactiveResponseMessage?.contextInfo?.stanzaId;

      // 0.0 בדיקה האם נשלחה האות "ת" לבדה ללא ציטוט נסיעה ספציפית
      // דרישת משתמש מפורשת: "אם אני שולח את המילה ת שלא יהיה כמו הפקודה תפוס!"
      // לכן: שליחת "ת" לבדה אינה עוצרת חיפוש, אינה פקודת תפוס, ואינה עושה כלום!
      const isLoneTav = /^[\s\.\,\!\?]*ת[\s\.\,\!\?]*$/.test(text) || norm === "ת" || norm === "תת";
      if (isLoneTav && !quotedStanzaId) {
        console.log(`ℹ️ [הודעת נהג ${senderPhone}]: נשלחה האות "ת" לבדה ללא ציטוט נסיעה. שולחים מדבקה והודעת הבהרה.`);
        await sendConfusedStickerAndMessage(sock, jid, senderPhone);
        continue;
      }

      // לחיצה על כפתור "✋ ת" בהתראה: המזהה של ההתראה מוטמע בכפתור
      const tapped = String(text || "").trim();

      // אחרי בקשה: "קיבלתי" / "לא קיבלתי", ואחרי "לא קיבלתי" שאלה אחת: למחוק מהרשימה?
      {
        const kind = Object.keys(ui.OUTCOME).find((k) => tapped.startsWith(ui.OUTCOME[k]))
          || Object.keys(ui.OUTCOME_WORDS).find((k) => ui.OUTCOME_WORDS[k].includes(tapped) || ui.OUTCOME_WORDS[k].includes(norm));
        if (kind) {
          const alertId = tapped.startsWith(ui.OUTCOME[kind]) ? tapped.slice(ui.OUTCOME[kind].length) : latestClaimedAlertId(senderPhone);
          if (!alertId) {
            await sendCard(sock, jid, ui.rideOutcomeMissingCard());
            continue;
          }
          if (kind === "got") {
            driverApp.setOutcomeByAlert(senderPhone, alertId, "got");
            // ואז מיד: כמה תותים להוריד לסדרן
            await sendCard(sock, jid, ui.rideGotCard(driverApp.feeInfoByAlert(senderPhone, alertId)));
          } else if (kind === "missed") {
            driverApp.setOutcomeByAlert(senderPhone, alertId, "missed");
            await sendCard(sock, jid, ui.rideMissedAskCard(alertId));
          } else {
            driverApp.setOutcomeByAlert(senderPhone, alertId, "missed", { remove: kind === "remove" });
            await sendCard(sock, jid, kind === "remove" ? ui.rideRemovedCard() : ui.rideKeptCard());
          }
          recordEvent("command", `נהג ${senderPhone} סימן נסיעה: ${kind}`);
          continue;
        }
      }
      const claimPrefix = [CLAIM_PRIVATE_PREFIX, CLAIM_BUTTON_PREFIX].find((prefix) => tapped.startsWith(prefix));
      const claimButtonId = claimPrefix ? tapped.slice(claimPrefix.length) : null;
      const privateOnly = claimPrefix === CLAIM_PRIVATE_PREFIX || PRIVATE_CLAIM_WORDS.has(norm);
      let targetAlertInfo = claimButtonId
        ? sentAlertsCache.get(claimButtonId) || null
        : quotedStanzaId ? sentAlertsCache.get(quotedStanzaId) : null;
      if (claimButtonId && !targetAlertInfo) {
        await sock.sendMessage(jid, { text: "⌛ הנסיעה הזו כבר לא זמינה לתפיסה דרך הבוט (ישנה מדי). פנה ישירות לסדרן." });
        continue;
      }
      const isClaimWord = Boolean(claimButtonId) || privateOnly || norm === "תן" || norm === "קח" || norm === "תן לי" || norm === "שלי" ||
        norm === "קח_נסיעה" || norm === "claim_ride" ||
        norm === "ת פה" || norm === "תן פה" || norm === "פה";

      if (!targetAlertInfo && isClaimWord) {
        targetAlertInfo = getLatestAlertForDriver(senderPhone);
      }

      const isClaimIntent = isClaimWord || ((norm === "ת" || norm === "ת פה" || norm === "תן פה") && quotedStanzaId && targetAlertInfo);

      if (isClaimIntent && targetAlertInfo) {
        const blocked = beginClaim(targetAlertInfo, senderPhone);
        if (blocked) {
          await sock.sendMessage(jid, { text: blocked });
          continue;
        }
        try {
          // תפיסת נסיעת טלגרם (לחיצה אוטומטית על Inline Button או תגובה בטלגרם)
          if (claimsThroughTelegram(targetAlertInfo, privateOnly)) {
            const tgResult = await claimTelegramRide(senderPhone, targetAlertInfo, telegramClaimOptions(targetAlertInfo, "תן"));
            if (tgResult.ok) markClaimed(targetAlertInfo, senderPhone);

            let claimReply = "";
            if (tgResult.ok) {
              claimReply = `🚕 *נסיעת טלגרם נתפסה בהצלחה!*\n\n${tgResult.message || "הנסיעה נתפסה!"}\n\n📍 *קבוצה:* ${targetAlertInfo.groupName}\n👤 *סדרן:* ${targetAlertInfo.senderName}\n`;
              if (targetAlertInfo.telegramUrl) {
                claimReply += `\n🔗 *פתח בטלגרם:* ${targetAlertInfo.telegramUrl}`;
              }
            } else {
              claimReply = `⚠️ *תפיסת נסיעה בטלגרם:*\n${tgResult.reason || tgResult.error || "לא ניתן היה לבצע תפיסה אוטומטית"}\n\n`;
              if (targetAlertInfo.telegramUrl) {
                claimReply += `🔗 *פתח באפליקציית טלגרם לתפיסה מיידית:*\n${targetAlertInfo.telegramUrl}`;
              }
            }
            await sendCard(sock, jid, tgResult.ok ? ui.claimSentCard(claimReply.trim(), targetAlertInfo.msgId) : { text: claimReply.trim() });
            recordEvent("command", `נהג ${senderPhone} תפס נסיעת טלגרם: ${tgResult.ok ? 'הצלחה' : 'נכשל'}`);
            continue;
          }

          const claimTextToSend = (norm === "ת פה" || norm === "תן פה" || norm === "פה") ? "ת פה" : "תן";
          const result = await sendWhatsAppClaim(targetAlertInfo, senderPhone, { claimText: claimTextToSend, privateOnly });
          const { sentInGroup, sentDirect, isDriveBot, sentDirectPhones, requestPhone } = result;
          if (result.sent) markClaimed(targetAlertInfo, senderPhone);

          let claimReply = result.sent
            ? `✋ *בקשת הנסיעה נשלחה. בהצלחה!*\n\n`
            : `⚠️ *בקשת הנסיעה לא נשלחה.*\n\n`;
          if (!result.connected) {
            claimReply += `⚠️ הוואטסאפ שלך מתחבר מחדש כרגע. נסה שוב בעוד כמה שניות, או פנה ישירות לסדרן.\n`;
          } else if (!result.sent && privateOnly && !requestPhone && !isDriveBot) {
            claimReply += `🔒 לא הצלחתי לשלוח בפרטי (לא נמצא מספר או שהשליחה נכשלה). לא שלחתי לקבוצה.\n`;
            if (targetAlertInfo.telegramUrl) claimReply += `🔗 ${targetAlertInfo.telegramUrl}\n`;
            claimReply += `לשליחה רגילה לחץ *✋ ת*.\n`;
          } else if (result.linkOnly) {
            claimReply += `🔗 לנסיעה הזו יש רק קישור טלגרם של דרייבוט, והטלגרם שלך לא מחובר לבוט - לכן לא שלחתי כלום.\nלתפיסה לחץ על הקישור: ${result.drivebotUrl}\n`;
          } else if (!result.sent) {
            claimReply += `⚠️ השליחה נכשלה, או שאין מספר סדרן וגישת כתיבה בקבוצה. אפשר לנסות שוב.\n`;
          } else if (isDriveBot) {
            claimReply += `🤖 *נסיעת דרייבוט:* נשלחה פקודת תפיסה ("${result.commandText}") ישירות לבוט של דרייבוט.\n✅ *לא נשלחה תגובה לקבוצה כנדרש!*\n`;
          } else if (requestPhone) {
            claimReply += `🎯 נשלח *"${claimTextToSend}"* עם ציטוט רק ל-${formatIsraeliPhone(requestPhone)}, כמו שכתוב בנסיעה. לא נשלח לקבוצה.\n`;
          } else if (privateOnly) {
            claimReply += `🔒 נשלח *"${claimTextToSend}"* עם ציטוט בפרטי בלבד (${sentDirectPhones.join(", ")}). לא נשלח לקבוצה.\n`;
          } else {
            if (sentInGroup) {
              claimReply += `✅ נשלחה תגובת *"${claimTextToSend}"* עם ציטוט בקבוצה: *${targetAlertInfo.groupName}*\n`;
            }
            if (sentDirect) {
              claimReply += `✅ נשלחה תגובה אישית לסדרן (${sentDirectPhones.join(", ")}) המצטטת את הודעת הנסיעה שלו עם *"${claimTextToSend}"*!\n`;
            }
          }

          claimReply += `\n📍 *קבוצה:* ${targetAlertInfo.groupName}\n`;
          claimReply += `👤 *סדרן:* ${targetAlertInfo.senderName} (${targetAlertInfo.senderPhone})`;

          await sendCard(sock, jid, result.sent ? ui.claimSentCard(claimReply, targetAlertInfo.msgId) : { text: claimReply });
          recordEvent("command", `נהג ${senderPhone} תפס נסיעה ${isDriveBot ? 'בדרייבוט' : privateOnly ? 'בפרטי בלבד' : ''} (קבוצה: ${sentInGroup}, פרטי: ${sentDirect})`);
          continue;
        } finally {
          endClaim(targetAlertInfo, senderPhone);
        }
      }

      // 0.1 מענה לשאלת מרחק ושכונה ("מרחק", "איפה זה", "איפה", "איזה שכונה")
      const isDistanceQuestion =
        norm === "מרחק" || norm === "מרחק?" ||
        norm === "איפה זה" || norm === "איפה" || norm === "איפה זה יוצא" ||
        norm === "איזה שכונה" || norm === "איפה הרחוב" ||
        norm === "קרוב" || norm === "רחוק" || norm === "מרחק מפה";

      if (isDistanceQuestion) {
        const targetRide = targetAlertInfo || getLatestAlertForDriver(senderPhone);
        if (!targetRide) {
          await sock.sendMessage(jid, {
            text: `ℹ️ *לא זוהתה נסיעה אחרונה לבדיקה.*\nצטט נסיעה ספציפית ושלח *"איפה זה"* או *"מרחק"* לקבלת שכונה, ק"מ וקישור Waze!`,
          });
          continue;
        }

        const rideText = targetRide.rideData?.cleanedText || targetRide.rawText || "";
        const detected = detectNeighborhood(rideText);
        const driverLoc = getDriverLocation(senderPhone);

        if (!detected || !detected.coords) {
          await sock.sendMessage(jid, {
            text: `📍 *בדיקת מיקום נסיעה:*\nנסיעה: "${rideText.slice(0, 100)}"\nלא זוהה רחוב ספציפי מוכר בטקסט.\n🚗 Waze כללי: https://waze.com/ul?q=בית+שמש&navigate=yes`,
          });
          continue;
        }

        const dist = calculateDistanceKm(driverLoc.lat, driverLoc.lng, detected.coords.lat, detected.coords.lng);
        let badge = "🟡 מרחק בינוני";
        if (dist.km <= 1.8) badge = "🟢 קרוב מאוד!";
        else if (dist.km > 4.5) badge = "🔴 רחוק יחסית";

        const wazeUrl = generateWazeUrl(detected.matchedStreet, "בית שמש", detected.coords);

        let infoReply = `📍 *עוזר נהג חכם – מידע שכונה ומרחק* 🚕\n`;
        infoReply += `━━━━━━━━━━━━━━━━━━━━\n`;
        infoReply += `🎯 *רחוב / יעד שזוהה:* ${detected.matchedStreet}\n`;
        infoReply += `🏙️ *שכונה:* *${detected.zoneName}* (בית שמש)\n`;
        infoReply += `📏 *מרחק ממך (${driverLoc.label}):* כ-*${dist.km} ק"מ* (כ-${dist.timeMinutes} דקות) ${badge}\n`;
        infoReply += `🧭 *ניווט ישיר ב-Waze:*\n${wazeUrl}\n`;
        infoReply += `━━━━━━━━━━━━━━━━━━━━\n`;
        infoReply += `💡 לתפיסת הנסיעה שלח עכשיו *"ת"* או *"תן"*`;

        await sock.sendMessage(jid, { text: infoReply });
        recordEvent("command", `נהג ${senderPhone} בירר מרחק ליעד: ${detected.matchedStreet} (${dist.km} ק"מ)`);
        continue;
      }

      // 0.2 עדכון מיקום ידני של הנהג (לדוגמה: "אני ברמה ד", "מיקום רמה ג", "אני בנחל קישון")
      const locMatch = text.match(/^(?:אני ב|אני נמצא ב|מיקום|אני)\s*(.+)$/i);
      // "אני לא ..." הוא שלילה, לא מיקום ("לא" הוא גם קיצור של "לרמה א")
      if (locMatch && !/^אני\s+לא(\s|$)/.test(text.trim()) &&!locMatch[1].startsWith("פנוי") && !locMatch[1].startsWith("מחפש") && !locMatch[1].startsWith("פ ")) {
        const detectedLoc = detectNeighborhood(locMatch[1]);
        if (detectedLoc && detectedLoc.coords) {
          setDriverLocation(senderPhone, {
            lat: detectedLoc.coords.lat,
            lng: detectedLoc.coords.lng,
            label: detectedLoc.zoneName,
          });
          await sock.sendMessage(jid, {
            text: `📍 *מיקומך עודכן בהצלחה ל-${detectedLoc.zoneName}!* 🚕\nמעכשיו בכל נסיעה שתשאל *"מרחק"* או *"איפה זה"*, המרחק יחושב ביחס ל${detectedLoc.zoneName}.`,
          });
          continue;
        }
      }

      // עצירת חיפוש (מצב תפוס) - רק כשכל ההודעה היא פקודת "תפוס", "עצור", "סגור"
      // אות "ת" לבדה ללא ציטוט נסיעה אינה עוצרת את החיפוש!
      if (isStopCommand(text)) {
        stopUserSearch(senderPhone);
        recordEvent("command", `חיפוש הופסק ע"י ${pushName} (${senderPhone})`);
        await sendSticker(sock, jid, STICKER_STOPPED_PATH);
        await sendCard(sock, jid, ui.searchStoppedCard());
        continue;
      }

      // משפט עם מילת עצירה ("הכביש סגור"): לא עוצרים ולא מדליקים חיפוש, מציעים כפתור
      if (hasStopWord(text)) {
        const search = getUserSearch(senderPhone);
        if (search.active) await sendCard(sock, jid, ui.confirmStopCard({ search }));
        else await sendConfusedStickerAndMessage(sock, jid, senderPhone);
        continue;
      }

      // אם הנהג שלח סתם "ת" בלי ציטוט של נסיעה מסוימת - לא עושים כלום ולא עוצרים חיפוש!
      if (norm === "ת") {
        continue;
      }


      const currentSearch = getUserSearch(senderPhone);

      // 1. טיפול בתשובה לשאלת אישור הוספת חיפוש במקביל (אם יש חיפוש בהמתנה לאישור)
      if (currentSearch.pendingSearch) {
        // אפשרות א': אישור הוספה במקביל
        if (norm === "1" || norm === "כן" || norm === "הוסף" || norm === "אשר" || norm === "אישור" || norm === "תוסיף" || norm === "להוסיף") {
          const res = confirmPendingSearch(senderPhone, false);
          recordEvent("command", `נוסף חיפוש מקבילי עבור ${senderPhone}: ${res.added.displayText}`);
          await sendSticker(sock, jid, STICKER_SPEED_PATH);
          await sendCard(sock, jid, ui.searchUpdatedCard({ title: "✅ *החיפוש נוסף.*", search: res.current }));
          continue;
        }

        // אפשרות ב': החלפה (רק החיפוש החדש)
        if (norm === "2" || norm === "החלף" || norm === "רק זה" || norm === "החלפה") {
          const res = confirmPendingSearch(senderPhone, true);
          recordEvent("command", `הוחלף חיפוש עבור ${senderPhone}: ${res.current.displayText}`);
          await sendSticker(sock, jid, STICKER_LIKE_PATH);
          await sendCard(sock, jid, ui.searchUpdatedCard({ title: "🔁 *החיפוש הוחלף.*", search: res.current }));
          continue;
        }

        // אפשרות ג': ביטול (do nothing / cancel staging)
        if (norm === "ביטול" || norm === "בטל" || norm === "לא" || norm === "0" || norm === "אל תוסיף") {
          const res = cancelPendingSearch(senderPhone);
          recordEvent("command", `בוטלה הוספת חיפוש עבור ${senderPhone}`);
          await sendCard(sock, jid, ui.searchUpdatedCard({ title: "👌 *בוטל, לא שיניתי כלום.*", search: res.current }));
          continue;
        }
      }

      if (!currentSearch.pendingSearch && [ui.CMD.add, ui.CMD.replace, ui.CMD.cancel].includes(norm)) {
        await sendCard(sock, jid, ui.nothingPendingCard());
        continue;
      }

      // 2. מחיקת חיפוש בודד לפי מספר (למשל: "מחק 2", "הסר 1")
      const removeMatch = norm.match(/^(?:מחק|הסר|בטל)\s+(\d+)$/);
      if (removeMatch) {
        const num = parseInt(removeMatch[1], 10);
        const res = removeUserSearchByIndex(senderPhone, num);
        if (res.success) {
          await sendCard(sock, jid, ui.searchUpdatedCard({ title: `🗑️ *הוסר:* ${res.removed.displayText}`, search: res.current }));
          continue;
        }
      }

      // 3. זיהוי פקודת חיפוש חדשה
      // "סביב חשמונאים 5" / "סביבי 10" (אחרי סיכת מיקום): כל נסיעה שהאיסוף שלה ברדיוס, לכל יעד
      const near = parseNearCommand(text, { here: lastLocation(senderPhone) });
      if (near?.error) {
        if (near.error === "needLocation") await sendCard(sock, jid, ui.nearNeedsLocationCard());
        else await sock.sendMessage(jid, { text: `⚠️ ${near.error}` });
        continue;
      }
      const isSearchCmd = Boolean(near) || isSearchCommand(text);

      if (isSearchCmd) {
        const parsed = near ? near.search : processDriverCommand(text);
        // בלי עיר מוכרת לא מתחילים חיפוש ריק: הנהג היה מחכה לנסיעות שלא יגיעו
        if (parsed.unknown) {
          const place = normalizeText(text).replace(/^(?:פנוי|פ)(?:\s+|$)/, "").replace(/(?:^|\s)(?:עכשיו|הכל|פנוי)(?=\s|$)/g, " ").trim();
          const around = place && !parseNearCommand(`סביב ${place} 5`)?.error;
          recordEvent("command", `חיפוש לא הופעל עבור ${senderPhone}: מקום לא מוכר "${place}"`);
          await sendCard(sock, jid, ui.unknownPlaceCard({ place, near: Boolean(around) }));
          continue;
        }
        const stageResult = addOrStageUserSearch(senderPhone, parsed);

        if (stageResult.status === "already_exists") {
          await sendCard(sock, jid, ui.searchExistsCard({ search: stageResult.current }));
          continue;
        }

        if (stageResult.status === "activated_immediately") {
          console.log(`[פקודת נהג ${senderPhone}]: "${text}" -> ${parsed.mode} | ${parsed.displayText}`);
          recordEvent("command", `הופעל חיפוש עבור ${senderPhone}: ${parsed.displayText}`);

          await sendSticker(sock, jid, STICKER_LIKE_PATH);
          await sendCard(sock, jid, ui.searchStartedCard({ search: stageResult.current }));
          continue;
        }

        if (stageResult.status === "pending_confirmation") {
          await sendCard(sock, jid, ui.pendingSearchCard({ search: stageResult.current, pending: stageResult.pending }));
          continue;
        }
      }

      // הודעה שלא זוהתה כפקודת חיפוש, תפיסת נסיעה או פקודת תפריט
      // דרישת משתמש מפורשת: "כל אות או משהו לא מוגדר ישלח מדבקה ומתחת הודעה לא הבנתי למה התכוונת"
      await sendConfusedStickerAndMessage(sock, jid, senderPhone);
      continue;
    }

    // ----------------------------------------------------
    // חלק ב': סריקת קבוצות בזמן אמת (הן מחשבונות נהגים מקושרים והן מהבוט הראשי)
    // ----------------------------------------------------
    if (isGroup) {
      recordEvent("group_msg", `הודעה בקבוצה: "${(text || "").slice(0, 45)}"`, {
        fromMe: m.key.fromMe,
        groupJid: jid,
        session: sessionContext.driverPhone || "main"
      });
      // כל נהג מקבל רק נסיעות מהקבוצות של הוואטסאפ המקושר שלו.
      // הבוט הראשי לא סורק קבוצות בכלל.
      if (sessionContext.isMainBot || !sessionContext.driverPhone) continue;

      // לחלון הקבוצה באפליקציה: 20 ההודעות האחרונות, רק בזיכרון
      driverApp.groupMessage(sessionContext.driverPhone, jid, {
        text, at: Number(m.messageTimestamp) * 1000 || Date.now(), fromMe: m.key.fromMe,
        sender: m.pushName || "", groupName: groupMetadataCache.get(jid)?.subject || "",
      });

      // הפצת נסיעה: ההודעה שהנהג עצמו הפיץ לא נסרקת אצלו כנסיעה
      const publishOwner = cleanPhone(sessionContext.driverPhone);
      if (m.key.fromMe && publisher.isOwnPublished(publishOwner, text)) continue;
      // מה עוד נכתב בקבוצה, כדי לדעת אם "ת 4" בלי ציטוט שייך להפצה של הנהג
      if (!publisher.repliesToMine(publishOwner, m.message, jid, text)) publisher.noteGroupText(publishOwner, jid, text, m.key.fromMe);
      // תשובה על נסיעה שהנהג הפיץ: בציטוט עוצרת את ההפצה, "ת 4" מיד אחריה בלי ציטוט רק מגיעה כמבקש
      if (!m.key.fromMe && publisher.repliesToMine(publishOwner, m.message, jid, text)) {
        const realPhone = await getRealSenderPhone(sock, jid, m).catch(() => "");
        publisher.onGroupMessage(publishOwner, {
          message: m.message,
          msgKey: m.key,
          groupJid: jid,
          groupName: groupMetadataCache.get(jid)?.subject || "",
          senderPhone: /^\d{9,13}$/.test(String(realPhone)) ? realPhone : "",
          senderName: m.pushName || "",
          text,
        });
        continue;
      }

      const targetDrivers = [];
      const ownerPhone = cleanPhone(sessionContext.driverPhone);
      // מנוי שהסתיים: לא סורקים בשבילו בכלל
      if (ownerPhone && getUserSearch(ownerPhone).active && !billing.isBlocked(ownerPhone)) targetDrivers.push(ownerPhone);

      if (targetDrivers.length === 0) continue;
      
      let groupName = "קבוצת וואטסאפ";
      let cachedMeta = groupMetadataCache.get(jid);
      if (!cachedMeta?.subject && sock.groupMetadata) {
        try {
          cachedMeta = await Promise.race([
            sock.groupMetadata(jid),
            new Promise((_, reject) => setTimeout(() => reject(new Error("groupMetadata timeout")), 1500))
          ]);
          if (cachedMeta?.subject) {
            groupMetadataCache.set(jid, cachedMeta);
            persistGroupMetadataSoon();
          }
        } catch (e) {
          // timeout or error - continue with fallback
        }
      }
      if (cachedMeta?.subject) {
        groupName = cachedMeta.subject;
      }

      // ניקוי פרסומות/פוטר דרייבוט לפני כל בדיקה
      // הודעה של דרייבוט עם כמה נסיעות (מופרדות ב-━━━): כל נסיעה נבדקת ונשלחת בנפרד, עם קוד התפיסה שלה
      const allRidesText = text;
      for (const text of splitDriveBotRides(allRidesText)) {
        const cleanedText = cleanSpamFromRide(text);
  
        const junk = detectNonRide(cleanedText);
        if (junk) {
          continue;
        }
  
        for (const driverPhone of targetDrivers) {
          const driverSearch = getUserSearch(driverPhone);
          if (!driverSearch.active) {
            recordEvent("filter_skip", `נהג ${driverPhone} ללא חיפוש פעיל`);
            continue;
          }
  
          const verdict = matchesAnySearch(cleanedText, driverSearch, groupName);
          if (!verdict.ok) {
            if (DEBUG_FILTER) console.log(`[נדחה ${driverPhone}] ${verdict.reason} | "${text.replace(/\n/g, " / ").slice(0, 160)}"`);
            recordEvent("filter_reject", `נהג ${driverPhone} (${driverSearch.displayText}): ${verdict.reason}`);
            continue;
          }
  
          // לפני הכפילות: נסיעה מקבוצה כבויה לא חוסמת את אותה נסיעה מקבוצה פעילה
          // לנהג שחסם סדרנים השולח נדרש כבר כאן: סדרן חסום מסונן לפני הכפילות, כך שאותה נסיעה מסדרן
          // אחר עדיין מגיעה. לשאר הנהגים המספר נמצא רק אחרי הכפילות, כמו קודם (לפעמים זו שליפה מוואטסאפ)
          let rideSenderPhone = driverApp.blocksDispatchers(driverPhone) ? await getRealSenderPhone(sock, jid, m, text) : null;
          const rideSenderName = m.key.fromMe ? (sock.user?.name || "אני") : (m.pushName || "סדרן");
          const skip = driverApp.filterRide(driverPhone, { text: cleanedText, groupJid: jid, senderPhone: rideSenderPhone, senderName: m.key.fromMe ? "" : m.pushName || "" });
          if (skip) {
            recordEvent("filter_reject", `נהג ${driverPhone}: ${skip}`);
            continue;
          }
  
          // עריכה של הודעה שכבר נשלחה לנהג (הסדרן תיקן מחיר/פרט) אינה נסיעה חדשה
          const editOf = editedOriginalId(m);
          if (editOf && wasAlerted(driverPhone, jid, editOf)) {
            if (DEBUG_FILTER) console.log(`[עריכה ${driverPhone}] הסדרן ערך נסיעה שכבר נשלחה, לא נשלחת שוב | "${text.replace(/\n/g, " / ").slice(0, 80)}"`);
            recordEvent("filter_dup", `עריכה של נסיעה שכבר נשלחה לנהג ${driverPhone}`);
            continue;
          }
  
          // בדיקת כפילות מבודדת לפי נהג. ref זוכר מאיזו קבוצה ואיזו התראה הגיעה הפעם הראשונה
          const dupRef = { source: "whatsapp", groupJid: jid, alertId: null };
          const dup = deduper.check(cleanedText, driverPhone, Date.now(), dupRef);
          const buildRideData = () => ({
            cleanedText,
            rawText: text,
            driverPhone,
            groupName,
            groupJid: jid,
            senderName: rideSenderName,
            senderPhone: rideSenderPhone,
            senderJid: m.key?.participant || m.key?.remoteJid || null,
            originalMsgKey: m.key || null,
            searchDesc: verdict.matchedSearch?.displayText || driverSearch.displayText,
            matchedReason: verdict.reason,
            matchedSearch: verdict.matchedSearch || null,
            activeSearchesSnapshot: (driverSearch.searches || []).map((s) => ({
              displayText: s.displayText,
              mode: s.mode,
              origin: s.origin,
              destination: s.destination,
            })),
          });
          if (dup.duplicate) {
            // הגיעה קודם מטלגרם: נוספת לאותה נסיעה, עם התפיסה בוואטסאפ
            if (canMergeSource(dup.ref, "whatsapp")) {
              if (rideSenderPhone === null) rideSenderPhone = await getRealSenderPhone(sock, jid, m, text);
              mergeSource(driverPhone, dup.ref, { source: "whatsapp", rideData: buildRideData(), originalMsg: m });
              continue;
            }
            if (DEBUG_FILTER) console.log(`[כפילות ${driverPhone}] ${dup.reason} | "${text.replace(/\n/g, " / ").slice(0, 80)}"`);
            recordEvent("filter_dup", `🔁 כפילות עבור ${driverPhone} (${driverName(driverPhone)}) - לא נשלחה שוב`, {
              text: cleanedText.slice(0, 2000),
              group: groupName,
              reason: dup.reason,
              driver: driverPhone,
            });
            // אותה נסיעה בקבוצה מועדפת: ההתראה שכבר נשלחה עוברת לקבוצה הזו (ת יישלח כאן)
            await preferGroupForDuplicate(sock, driverPhone, dup.ref, { jid, groupName, text, cleanedText, m }).catch((err) => recordError("prefer_group", err, { driverPhone }));
            continue;
          }

          if (rideSenderPhone === null) rideSenderPhone = await getRealSenderPhone(sock, jid, m, text);
          const rideData = buildRideData();
  
          // שליחה לנהג: קודם דרך הבוט הראשי (עם התראה בטלפון), ובגיבוי דרך חשבון הנהג
          const result = await deliverRideAlert(sock, driverPhone, rideData, m);
          alertDelivered(driverPhone, dupRef, result.alertId);
          if (result.ok) {
            markAlerted(driverPhone, jid, m.key?.id);
            // בזמן השליחה הגיעה אותה נסיעה מקבוצה מועדפת
            if (dupRef.pendingSwitch) await preferGroupForDuplicate(sock, driverPhone, dupRef, dupRef.pendingSwitch).catch(() => false);
          }
  
          if (result.ok) {
            console.log(`[נשלח לנהג ${driverPhone} דרך ${result.via}] (${verdict.reason}): "${cleanedText.replace(/\n/g, " / ").slice(0, 80)}" | קבוצה: ${groupName}`);
            recordEvent("sent", `🚕 נסיעה נשלחה ל${driverName(driverPhone)} (${driverPhone})`, {
              text: cleanedText.slice(0, 2000),
              group: groupName,
              sender: [rideSenderName, rideSenderPhone].filter(Boolean).join(" · "),
              search: verdict.matchedSearch?.displayText || driverSearch.displayText || "",
              reason: verdict.reason,
              driver: driverPhone,
              via: result.via,
            });
          } else {
            recordError("ride_delivery_failed", new Error(result.error), { driverPhone, groupName });
            recordEvent("delivery_error", `שגיאה במסירת נסיעה לנהג ${driverPhone}: ${result.error}`);
          }
        }
      }
    }
  }
}

// לכרטיס הנהג באתר: רשימת הקבוצות נשמרת 10 דקות (שליפה מוואטסאפ היא פעולת רשת)
const groupsCache = new Map();
async function cachedDriverGroups(phone) {
  const hit = groupsCache.get(phone);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.groups;
  const groups = await listDriverGroups(phone);
  if (groups) groupsCache.set(phone, { at: Date.now(), groups });
  return groups ?? hit?.groups ?? null;
}

// כל הקבוצות של הנהג בוואטסאפ שלו (לאפליקציה ולרשימות ההפצה). null = לא מחובר
// קבוצה שרק מנהלים שולחים בה (announce), והנהג לא מנהל בה: אי אפשר להפיץ אליה
function groupLockedFor(g, sock) {
  if (!g?.announce) return false;
  const mine = new Set([sock?.user?.id, sock?.user?.lid].filter(Boolean).map((id) => String(id).split(/[:@]/)[0]));
  const me = (g.participants || []).find((p) => [p?.id, p?.lid, p?.phoneNumber, p?.jid].some((id) => id && mine.has(String(id).split(/[:@]/)[0])));
  return !(me?.admin === "admin" || me?.admin === "superadmin");
}

// מיון לפי האותיות בלבד: אימוג'י, פרחים ותווים נסתרים בתחילת השם לא מזיזים את הקבוצה לראש הרשימה
function groupSortKey(name) {
  return String(name || "").normalize("NFKC").replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim().toLowerCase() || "\uffff";
}

async function listDriverGroups(phone) {
  const session = getDriverSession(phone);
  const sock = session?.status === "connected" ? session.sock : null;
  if (!sock?.groupFetchAllParticipating || String(sock.user?.id || "").split(/[:@]/)[0] !== phone) return null;
  let timer;
  try {
    const all = await Promise.race([
      sock.groupFetchAllParticipating(),
      new Promise((resolve, reject) => { timer = setTimeout(() => reject(new Error("groups timeout")), 18000); }),
    ]);
    for (const g of Object.values(all || {})) {
      if (g?.id && g.subject && !groupMetadataCache.get(g.id)?.subject) groupMetadataCache.set(g.id, g);
    }
    const live = Object.values(all || {}).filter((g) => String(g?.id).endsWith("@g.us") && !g.isCommunity);
    // וואטסאפ לא תמיד מחזיר לחבר רגיל קבוצות של קהילה (למשל קבוצת ההכרזות).
    // משלימים מהמטמון קבוצות שהנהג רשום בהן כמשתתף. קבוצה שרק מנהלים כותבים בה מסומנת נעולה כרגיל
    const have = new Set(live.map((g) => g.id));
    const meJid = `${phone}@s.whatsapp.net`;
    const meLid = sock.user?.lid ? `${String(sock.user.lid).split("@")[0].split(":")[0]}@lid` : null;
    const extra = [];
    for (const [id, g] of groupMetadataCache.entries()) {
      if (have.has(id) || !id.endsWith("@g.us") || !g?.subject || g.isCommunity) continue;
      if (!(g.participants || []).some((p) => p?.id === meJid || p?.phoneNumber === meJid || (meLid && p?.id === meLid))) continue;
      extra.push({ ...g, id });
    }
    if (extra.length) console.log(`[קבוצות נהג] ${phone}: ${live.length} מוואטסאפ + ${extra.length} מהמטמון: ${extra.map((g) => g.subject).join(" | ").slice(0, 400)}`);
    // קבוצה שוואטסאפ החזיר בלי שם: מהמטמון, משם הקהילה (קבוצת ההכרזות או הכללית של קהילה באה לפעמים בלי שם),
    // ואם אין, שואלים את וואטסאפ על הקבוצה עצמה (עד 15, בלי לעכב את הרשימה יותר מ-5 שניות)
    const byId = new Map(Object.values(all || {}).map((g) => [g?.id, g]));
    const subjectOf = (id) => byId.get(id)?.subject || groupMetadataCache.get(id)?.subject || "";
    const named = [...live, ...extra].map((g) => {
      if (g.subject) return g;
      const cached = groupMetadataCache.get(g.id)?.subject;
      if (cached) return { ...g, subject: cached };
      const parent = g.linkedParent && subjectOf(g.linkedParent);
      if (parent) return { ...g, subject: g.isCommunityAnnounce ? `${parent} · הכרזות` : parent };
      return g;
    });
    const unnamed = named.filter((g) => !g.subject).slice(0, 15);
    if (unnamed.length && sock.groupMetadata) {
      let wait;
      const fetched = await Promise.race([
        Promise.allSettled(unnamed.map((g) => sock.groupMetadata(g.id))),
        new Promise((resolve) => { wait = setTimeout(() => resolve([]), 5000); }),
      ]);
      clearTimeout(wait);
      for (const r of fetched) {
        const meta = r.status === "fulfilled" ? r.value : null;
        if (!meta?.id || !meta.subject) continue;
        groupMetadataCache.set(meta.id, meta);
        const g = named.find((x) => x.id === meta.id);
        if (g) g.subject = meta.subject;
      }
      persistGroupMetadataSoon();
      const still = named.filter((g) => !g.subject).length;
      console.log(`[קבוצות נהג] ${phone}: ${unnamed.length} בלי שם, ${unnamed.length - still} הושלמו`);
    }
    return named
      .map((g) => ({ id: g.id, name: g.subject || "קבוצה ללא שם", size: g.size || g.participants?.length || 0, locked: groupLockedFor(g, sock) }))
      .sort((a, b) => groupSortKey(a.name).localeCompare(groupSortKey(b.name), "he", { numeric: true }));
  } catch (err) {
    recordError("driver_app_groups", err);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// ==========================================
// הפצת נסיעה (ride-publisher.js)
// השליחה לקבוצות מהוואטסאפ של הנהג. ההודעות לנהג (מבקשים, סיכום, רשימות) מהבוט הראשי.
// ==========================================
const groupNameOf = (id) => groupMetadataCache.get(id)?.subject || "קבוצה";

const publisher = createRidePublisher({
  file: path.join(__dirname, "driver-app-data", "ride-publish.json"),
  // מחיר הנסיעה לעמלה באחוזים: אותו זיהוי מחיר של הבוט
  priceOf: (text) => extractPrice(text) || 0,
  getSock: (phone) => {
    const session = getDriverSession(phone);
    return session?.status === "connected" && session.sock ? session.sock : null;
  },
  notify: (phone, event) => notifyPublishEvent(phone, event),
  // אותו מראה כמו ההתראות, עם הנוסח של הנהג ("נוסח פרסום")
  formatPost: (phone, job) => buildPostText({ text: job.text, name: driverName(phone), phone, id: job.id }, driverApp.getStyle(phone).post),
  onChange: (phone) => driverApp.publishChanged(phone),
  groupName: (id) => groupNameOf(id),
  onError: (err) => {
    console.error("הפצת נסיעה:", err?.message || err);
    try { recordError("ride_publisher", err); } catch (e) {}
  },
});


// רשימות בוואטסאפ של הנהג: שם הקבוצה נטען לפני הסנכרון, כדי שההודעה לנהג תציג שמות
setDriverLabelHandler(async (driverPhone, kind, data) => {
  const phone = cleanPhone(driverPhone);
  try {
    const chatId = data?.association?.chatId;
    if (kind === "association" && String(chatId || "").endsWith("@g.us") && !groupMetadataCache.get(chatId)?.subject) {
      const sock = getDriverSession(phone)?.sock;
      let timer;
      const meta = await Promise.race([
        sock?.groupMetadata?.(chatId),
        new Promise((resolve) => { timer = setTimeout(() => resolve(null), 4000); }),
      ]).catch(() => null);
      clearTimeout(timer);
      if (meta?.subject) {
        groupMetadataCache.set(chatId, meta);
        persistGroupMetadataSoon();
      }
    }
    if (kind === "edit") publisher.onLabelEdit(phone, data, groupNameOf);
    else publisher.onLabelAssociation(phone, data, groupNameOf);
  } catch (err) {
    recordError("publish_labels", err);
  }
});

// מי ששלח הודעה פרטית לוואטסאפ של הנהג: מספר אמיתי, או "" כשמוסתר. null = הבוט או הנהג עצמו
async function privateSenderPhone(sock, m, jid, owner) {
  const bot = cleanPhone(loadUsersData().botPhone || getMainBotStatus().phone);
  let senderPhone = "";
  for (const candidate of [jid, m.key.remoteJidAlt, m.key.senderPn, m.key.senderPN]) {
    if (String(candidate || "").endsWith("@s.whatsapp.net")) {
      senderPhone = cleanPhone(candidate);
      break;
    }
  }
  if (!senderPhone && jid.endsWith("@lid")) {
    try {
      senderPhone = cleanPhone(await sock.signalRepository?.lidMapping?.getPNForLID(jid)) || "";
    } catch (e) {}
  }
  if (senderPhone && (senderPhone === bot || senderPhone === owner || isLid(senderPhone))) {
    if (isLid(senderPhone)) senderPhone = "";
    else return null;
  }
  return senderPhone;
}

// תמונה / קובץ ממי שחייב לנהג עמלה: "📸💰 X שלח לך תמונה, אולי אישור העברה" עם כפתור "שילם"
async function noteFeeReceipt(sock, m, jid, kind, owner, quote = "") {
  if (!jid.endsWith("@s.whatsapp.net") && !jid.endsWith("@lid")) return;
  const senderPhone = await privateSenderPhone(sock, m, jid, owner);
  if (senderPhone === null) return;
  const fees = publisher.feeReceipt(owner, { senderPhone, jid });
  if (!fees.length) return;
  await sendToDriver(owner, ui.feeReceiptCard({ name: fees[0].name || m.pushName || "נהג", fees, kind, quote }));
  recordEvent("system", `עמלה: ${owner} קיבל ${kind} ממי שחייב (${fees.length})`);
}

// הודעה פרטית בוואטסאפ של הנהג: אולי מבקש לנסיעה שהפיץ. ההחלטה ב-publisher.onPrivateMessage
async function notePrivatePublishReply(sock, m, jid, text, owner) {
  if (!jid.endsWith("@s.whatsapp.net") && !jid.endsWith("@lid")) return;
  // בדיקה זולה לפני כל מיפוי מספר: יש ציטוט, או הודעה קצרה
  if (!quotedIdOf(m.message) && String(text).trim().length > 60) return;
  const senderPhone = await privateSenderPhone(sock, m, jid, owner);
  if (senderPhone === null) return;
  publisher.onPrivateMessage(owner, {
    message: m.message,
    msgKey: m.key,
    chatJid: jid,
    senderPhone,
    senderName: m.pushName || "",
    text,
  });
}

// טלגרם חובר מהאפליקציה או מהאתר: גם בוואטסאפ מגיע אישור, עם הקישור האישי לבוט הטלגרם
function telegramLinkedNotice(phone, result) {
  if (result?.connected && !result.need2FA && !isUserAdmin(phone)) {
    sendToDriver(phone, ui.telegramConnectedCard(result.username, getBotLinkStatus(phone))).catch(() => {});
  }
  return result;
}

async function sendToDriver(phone, card, quoted = null) {
  const mainSock = getMainBotSock();
  if (!mainSock || !getMainBotStatus().connected) return null;
  return await sendCard(mainSock, getDestinationJid(phone), card, { quoted });
}

async function notifyPublishEvent(phone, event) {
  driverApp.publishEvent(phone, event);
  let card = null;
  let quoted = null;
  if (event.type === "request") {
    card = ui.publishRequestCard(event);
    // לחיצה על הציטוט קופצת לבקשה בקבוצה
    const q = event.requester.quote;
    if (q?.msgId && q.groupJid) {
      quoted = {
        key: { remoteJid: q.groupJid, id: q.msgId, fromMe: false, participant: q.participant || undefined },
        message: { conversation: q.text || "ת" },
      };
    }
  } else if (event.type === "signal") card = ui.publishSignalCard(event);
  else if (event.type === "finished") card = ui.publishFinishedCard(event);
  else if (event.type === "list-synced") card = ui.listSyncedCard(event);
  else if (event.type === "list-ask-merge") card = ui.listAskMergeCard(event);
  else if (event.type === "list-ask-delete") card = ui.listAskDeleteCard(event);
  if (card) await sendToDriver(phone, card, quoted);
}

// נסיעה שהוקלדה אחרי "הפץ" ומחכה לבחירת רשימה
const pendingPublish = new Map(); // phone -> { text, at }
const PUBLISH_DRAFT_MS = 15 * 60 * 1000;
const LIST_ANSWERS = { "החלף": ["merge", "replace"], "הוסף": ["merge", "add"], "השאר": ["merge", "keep"], "מחק": ["delete", "yes"], "שמור": ["delete", "no"] };

async function handlePublishCommand(sock, jid, rawPhone, text, norm) {
  const phone = cleanPhone(rawPhone);
  const reply = (card) => sendCard(sock, jid, card);
  try {
    let m;
    // לפני "הפץ <נסיעה>": "הפץ שוב 12345" היא פקודה ולא נסיעה
    if ((m = norm.match(/^הפץ שוב (\d{4,})$/))) {
      await reply(ui.publishStartedCard({ job: publisher.republish(phone, m[1]) }));
      return true;
    }
    // עריכה: "ערוך הפצה 12345" ואחריו הנוסח החדש (אפשר בכמה שורות)
    const editMatch = String(text || "").match(/^\s*ערוך הפצה\s+(\d{4,})\s*([\s\S]*)$/);
    if (editMatch) {
      if (editMatch[2].trim().length < 3) {
        await reply(ui.publishEditHintCard({ job: publisher.job(phone, editMatch[1]) }));
        return true;
      }
      await reply(ui.publishEditedCard(await publisher.edit(phone, editMatch[1], { text: editMatch[2] })));
      return true;
    }
    const draft = String(text || "").match(/^\s*(?:הפץ|פרסם)[\s:]+([\s\S]{3,})$/);
    if (draft) {
      const { text: body, customerPhone } = splitCustomerPhone(draft[1]);
      if (body.length > PUBLISH_LIMITS.maxText) throw new PublishError(400, `הנסיעה ארוכה מדי (עד ${PUBLISH_LIMITS.maxText} תווים)`);
      pendingPublish.set(phone, { text: draft[1], at: Date.now() });
      await reply(ui.publishPreviewCard({ text: body, customerPhone, lists: publisher.getLists(phone) }));
      return true;
    }
    if ((m = norm.match(/^שלח הפצה (\d{1,2})$/))) {
      const pending = pendingPublish.get(phone);
      if (!pending || Date.now() - pending.at > PUBLISH_DRAFT_MS) {
        throw new PublishError(404, "אין נסיעה שמחכה לשליחה. כתוב *הפץ* ואחריו הנסיעה.");
      }
      const job = publisher.start(phone, { text: pending.text, list: Number(m[1]) });
      pendingPublish.delete(phone);
      await reply(ui.publishStartedCard({ job }));
      return true;
    }
    if (norm === "בטל הפצה") {
      pendingPublish.delete(phone);
      await reply(ui.publishCancelledCard());
      return true;
    }
    if ((m = norm.match(/^המשך הפצה (\d+)$/))) {
      await reply(ui.publishStartedCard({ job: publisher.resume(phone, m[1]) }));
      return true;
    }
    if ((m = norm.match(/^עצור הפצה (\d+)$/))) {
      publisher.stop(phone, m[1]); // הסיכום מגיע מיד מהלולאה
      return true;
    }
    // "נ" לשאר המבקשים: הנסיעה כבר נתפסה
    if ((m = norm.match(/^(?:נ לשאר|שלח נ) (\d{4,})$/))) {
      await reply(ui.publishTakenCard(await publisher.sendTaken(phone, m[1])));
      return true;
    }
    // באילו מהקבוצות שלך המבקש נמצא
    if ((m = norm.match(/^(?:קבוצות משותפות|הצג קבוצות) (\d{4,}) (\d+)$/))) {
      await reply(ui.publishSharedGroupsCard(await publisher.sharedGroups(phone, m[1], m[2])));
      return true;
    }
    if ((m = norm.match(/^תן נסיעה (\d+) (\d+)$/))) {
      await reply(ui.publishGivenCard({ job: await publisher.give(phone, m[1], m[2]) }));
      return true;
    }
    if ((m = norm.match(/^(ביצע|לא לקח) (\d{4,}) (\d+)$/))) {
      const n = Number(m[3]);
      const job = publisher.setOutcome(phone, m[2], n, m[1] === "ביצע" ? "done" : "cancelled");
      await reply(ui.publishOutcomeCard({ job, n }));
      return true;
    }
    // הסרת בקשה של נהג (לא רוצה לתת לו), או החזרה שלה. בלי הודעה אליו
    if ((m = norm.match(/^(הסר מבקש|החזר מבקש) (\d{4,}) (\d+)$/))) {
      await reply(ui.publishJobCard({ job: publisher.dismiss(phone, m[2], Number(m[3]), m[1] === "הסר מבקש") }));
      return true;
    }
    // "שלח תודה 12345 1", עם מחיר בסוף: "שלח תודה 12345 1 50", ועם עמלה שתקבע עכשיו: "שלח תודה 12345 1 עמלה 15"
    if ((m = norm.match(/^שלח תודה (\d{4,}) (\d+)(?: (\d{2,4}))?(?: עמלה (\d{1,4}(?: \d{1,2})?))?$/))) {
      const n = Number(m[2]);
      if (m[3]) publisher.setPrice(phone, m[1], m[3]);
      // "12.5" אחרי normalizeText הופך ל-"12 5"
      const fee = m[4] ? m[4].replace(" ", ".") : undefined;
      const job = await publisher.sendThanks(phone, m[1], n, { fee });
      await reply(ui.publishThanksSentCard({ job, n, text: publisher.thanksText(phone, m[1], n) }));
      return true;
    }
    if ((m = norm.match(/^סגור הפצה (\d{4,})$/))) {
      await reply(ui.publishClosedCard({ job: publisher.close(phone, m[1]) }));
      return true;
    }
    if ((m = norm.match(/^מחיר הפצה (\d{4,}) (\d{1,4})$/))) {
      await reply(ui.publishJobCard({ job: publisher.setPrice(phone, m[1], m[2]) }));
      return true;
    }
    if ((m = norm.match(/^הפצה (\d{4,})$/))) {
      await reply(ui.publishJobCard({ job: publisher.job(phone, m[1]) }));
      return true;
    }
    if (norm === "ההפצות שלי" || norm === "הפצות") {
      await reply(ui.myJobsCard({ jobs: publisher.jobs(phone) }));
      return true;
    }
    if ((m = norm.match(/^מחק הפצה (\d{4,})$/))) {
      publisher.archive(phone, m[1]);
      await reply(ui.publishArchivedCard());
      return true;
    }
    // ---------- מעקב עמלות: מי שילם ומי לא, תזכורת עדינה, סיכום חודשי ----------
    if (["עמלות", "מעקב עמלות", "מי שילם", "מי לא שילם"].includes(norm)) {
      await reply(ui.feesCard({ fees: publisher.feesOf(phone) }));
      return true;
    }
    const PAID_WORDS = { "ביט": "bit", "פייבוקס": "paybox", "מזומן": "cash", "העברה": "bank" };
    if ((m = norm.match(/^(שולמה עמלה|לא שולמה עמלה) (\d{4,}) (\d+)(?: (ביט|פייבוקס|מזומן|העברה))?$/))) {
      await reply(ui.feesCard({ fees: publisher.markFeePaid(phone, `${m[2]}:${Number(m[3])}`, m[1] === "שולמה עמלה", PAID_WORDS[m[4]] || "") }));
      return true;
    }
    // ---------- חובות לפי נהג ----------
    if (["חובות", "חובות לפי נהג", "מי חייב", "מי חייב לי"].includes(norm)) {
      await reply(ui.debtorsCard({ debtors: publisher.debtorsOf(phone) }));
      return true;
    }
    // המספר של הנהג יכול להגיע עם רווחים ("053 333 3331" אחרי normalizeText)
    if ((m = norm.match(/^(חוב|סגור חוב|תזכורת חוב) ([\d ]{6,20}?)(?: (ביט|פייבוקס|מזומן|העברה))?$/))) {
      const who = m[2].replace(/\s/g, "");
      if (m[1] === "חוב") await reply(ui.debtorCard({ debtor: publisher.debtorOf(phone, who) }));
      else if (m[1] === "סגור חוב") {
        const out = publisher.settleDebtor(phone, who, PAID_WORDS[m[3]] || "");
        await reply(ui.debtorCard({ debtor: out.debtor, note: `✅ *החוב של ${out.debtor.name} נסגר:* ${out.sum} ₪ על ${out.settled} נסיעות.` }));
      } else {
        const out = await publisher.remindDebtor(phone, who);
        await reply(ui.feeReminderSentCard({ name: out.debtor.name, text: out.text }));
      }
      return true;
    }
    if ((m = norm.match(/^(ויתור עמלה|בטל ויתור) (\d{4,}) (\d+)$/))) {
      const out = publisher.waiveFee(phone, `${m[2]}:${Number(m[3])}`, m[1] === "ויתור עמלה");
      await reply(ui.debtorCard({ debtor: out.debtor, note: m[1] === "ויתור עמלה" ? "🎁 ויתרת על העמלה. היא לא נספרת בחוב ובהכנסה." : "↩️ העמלה חזרה לחוב." }));
      return true;
    }
    if ((m = norm.match(/^תזכורת עמלה (\d{4,}) (\d+)$/))) {
      const key = `${m[1]}:${Number(m[2])}`;
      const { fees, text: sentText } = await publisher.remindFee(phone, key);
      const name = [...fees.unpaid, ...fees.paid].find((e) => e.key === key)?.name || "נהג";
      await reply(ui.feeReminderSentCard({ name, text: sentText }));
      return true;
    }
    if (norm === "תזכורת לכולם" || norm === "תזכורת עמלות") {
      await reply(ui.feeRemindAllCard(await publisher.remindAll(phone)));
      return true;
    }
    if (["סיכום עמלות", "סיכום חודשי", "עמלות החודש", "רווחים"].includes(norm)) {
      const fees = publisher.feesOf(phone);
      await reply(ui.feeMonthCard({ month: fees.month, previous: fees.previous }));
      return true;
    }
    if (["סיכום עמלות קודם", "עמלות חודש שעבר", "סיכום חודש שעבר"].includes(norm)) {
      const fees = publisher.feesOf(phone);
      await reply(ui.feeMonthCard({ month: fees.previous }));
      return true;
    }
    if ((m = norm.match(/^תזכורת אוטומטית(?: (\d{1,2}|כבוי|כבויה|בטל|לא))?(?: ימים)?$/))) {
      if (m[1]) publisher.setSettings(phone, { remindDays: /^\d+$/.test(m[1]) ? Number(m[1]) : 0 });
      const days = publisher.getSettings(phone).remindDays;
      await reply({
        text: days
          ? `⏰ *תזכורת אוטומטית פועלת.*\nמי שלא שילם ${days} ימים אחרי הודעת התודה יקבל ממך תזכורת עדינה אחת (בבוקר, מהוואטסאפ שלך). מי שכבר הזכרת לו בעצמך לא יקבל.\nלכבות: *תזכורת אוטומטית כבוי*`
          : `⏰ *תזכורת אוטומטית כבויה.*\nתזכורת נשלחת רק כשאתה מבקש (*עמלות*).\nלהפעיל: *תזכורת אוטומטית 3* (אחרי 3 ימים בלי תשלום).`,
        buttons: [{ id: "עמלות", text: "💰 עמלות" }],
      });
      return true;
    }
    // הגדרות העמלה והודעת התודה
    const settingsCard = () => ui.publishSettingsCard({ settings: publisher.getSettings(phone), preview: publisher.previewThanks(phone) });
    if (norm === "הגדרות הפצה" || norm === "עמלה" || norm === "תשלום ועמלה" || norm === "תשלומים") {
      await reply(settingsCard());
      return true;
    }
    const raw = String(text || "").trim();
    // "עמלה 10%" / "עמלה 10 אחוז" = אחוז מהנסיעה. "עמלה 6" = סכום קבוע
    if ((m = raw.match(/^עמלה\s*:?\s*(\d{1,3}(?:\.\d{1,2})?)\s*(%|אחוז|אחוזים)?\s*(?:₪|שח|ש"ח)?$/))) {
      publisher.setSettings(phone, m[2] ? { feeMode: "percent", percent: Number(m[1]) } : { feeMode: "fixed", fee: Number(m[1]) });
      await reply(settingsCard());
      return true;
    }
    const PAY_COMMANDS = { "ביט": "bit", "פייבוקס": "paybox", "העברה": "bank", "העברה בנקאית": "bank", "תשלום": "other" };
    if ((m = raw.match(/^(העברה בנקאית|ביט|פייבוקס|העברה|תשלום)[\s:]+([\s\S]{2,120})$/))) {
      const value = m[2].trim();
      publisher.setSettings(phone, { pay: { [PAY_COMMANDS[m[1]]]: /^(מחק|ללא|אין)$/.test(value) ? "" : value } });
      await reply(settingsCard());
      return true;
    }
    if ((m = raw.match(/^נוסח תודה[\s:]*([\s\S]{0,200})$/))) {
      publisher.setSettings(phone, { thanks: m[1] });
      await reply(settingsCard());
      return true;
    }
    // כל הודעת החיוב בנוסח משלך: "נוסח הודעה" ואחריו ההודעה, עם שדות כמו {שם} {עמלה} {ביט}
    if ((m = raw.match(/^נוסח הודעה[\s:]*([\s\S]*)$/))) {
      const body = m[1].trim();
      if (!body) {
        const s = publisher.getSettings(phone);
        await reply(ui.publishTemplateCard({ template: s.template || publisher.defaultTemplate(phone), custom: Boolean(s.template), fields: publisher.templateFields }));
        return true;
      }
      publisher.setSettings(phone, { template: /^(מחק|רגיל|ברירת מחדל)$/.test(body) ? "" : body });
      await reply(settingsCard());
      return true;
    }
    // שם משלך לרשימה: "שם להפצה ירושלים", "שם להפצה ב צפון". "מחק" מחזיר לשם הרגיל
    if ((m = raw.match(/^שם להפצה(?:\s+([בגדהוזחטי])(?=\s))?\s+(.{1,30})$/))) {
      const no = listNoForLetter(m[1]);
      const title = m[2].trim();
      publisher.setListTitle(phone, no, /^(מחק|רגיל)$/.test(title) ? "" : title);
      await reply(ui.publishListsCard({ publish: { lists: publisher.getLists(phone) } }));
      return true;
    }
    if ((m = norm.match(/^(הוסף ל|הסר מ)הפצה(?: ([בגדהוזחטי]))? ([\d\s]+)$/))) {
      const no = listNoForLetter(m[2]);
      const nums = m[3].trim().split(/\s+/).map(Number).filter((n) => n > 0);
      const groups = await listDriverGroups(phone);
      if (!groups) {
        await reply(ui.allGroupsCard({ groups: null, lists: [] }));
        return true;
      }
      const list = publisher.editList(phone, no, groups, m[1] === "הוסף ל" ? { add: nums } : { remove: nums });
      await reply(ui.listEditedCard({ list }));
      return true;
    }
    if ((m = norm.match(/^רשימה (החלף|הוסף|השאר|מחק|שמור) (\d{1,2})$/))) {
      const [kind, choice] = LIST_ANSWERS[m[1]];
      await reply(ui.listAnsweredCard({ list: publisher.answer(phone, kind, Number(m[2]), choice, groupNameOf) }));
      return true;
    }
    if (norm === "הקבוצות שלי" || norm === "כל הקבוצות" || norm === "קבוצות") {
      await reply(ui.allGroupsCard({ groups: await listDriverGroups(phone), lists: publisher.getLists(phone) }));
      return true;
    }
    return false;
  } catch (err) {
    if (!(err instanceof PublishError)) recordError("publish_command", err);
    await reply(ui.publishErrorCard(err instanceof PublishError ? err.message : "משהו השתבש. נסה שוב."));
    return true;
  }
}

// ==========================================
// מנוי חודשי (billing.js) וסיכום שבועי (weekly-summary.js)
// ==========================================
const billing = createBilling({
  file: path.join(__dirname, "driver-app-data", "billing.json"),
  onError: (err) => {
    console.error("מנויים:", err?.message || err);
    try { recordError("billing", err); } catch (e) {}
  },
});
const blockedNoticeAt = new Map(); // phone -> ms
const adminJid = () => `${cleanPhone(loadUsersData().adminPhone || "972515157166")}@s.whatsapp.net`;

// ==========================================
// פניות של נהגים למנהל (support-tickets.js)
// הנהג כותב באפליקציה -> המנהל מקבל מהבוט בוואטסאפ ובאתר. תשובה בציטוט / "ענה 1001 ..." / מהאתר
// -> הנהג מקבל באפליקציה ובוואטסאפ האישי
// ==========================================
const supportAdminText = (t, message) => {
  const isNew = t.messages.length === 1;
  return `📩 *${isNew ? "פנייה חדשה" : "הודעה נוספת בפנייה"} #${t.id}*\n` +
    `👤 ${t.name || driverName(t.phone) || "נהג"} · ${formatIsraeliPhone(t.phone)}${t.appVersion ? ` · אפליקציה ${t.appVersion}` : ""}\n\n` +
    `${message.text}\n\n` +
    `↩️ לתשובה: השב בציטוט להודעה הזו, או כתוב *ענה ${t.id}* ואחריו התשובה.\n🔒 לסגירה: *סגור פנייה ${t.id}*`;
};
const support = createSupport({
  file: path.join(__dirname, "driver-app-data", "support.json"),
  notifyAdmin: async (t, message) => {
    const sock = getMainBotSock();
    recordEvent("support", `פנייה #${t.id} מ-${t.phone}: ${message.text.slice(0, 60)}`);
    if (!sock || !getMainBotStatus().connected) {
      const text = supportAdminText(t, message).split("\n\n↩️")[0];
      return (await sendBugReportToGroup(null, `${text}\n\n_הבוט מנותק, אפשר לענות מהאתר._`)) ? "sent" : null;
    }
    const sent = await sock.sendMessage(adminJid(), { text: supportAdminText(t, message) });
    return sent?.key?.id || "sent";
  },
  notifyDriver: async (t, message) => {
    const sent = await sendToDriver(t.phone, {
      text: `💬 *תשובה מהמנהל לפנייה #${t.id}:*\n\n${message.text}\n\n` +
        (t.status === "closed" ? "🔒 הפנייה נסגרה. אפשר לפתוח פנייה חדשה באפליקציה." : "אפשר להמשיך לכתוב באפליקציה: הגדרות > פניות למנהל."),
    }).catch(() => null);
    return Boolean(sent);
  },
  onChange: (t) => driverApp?.supportChanged?.(t.phone),
  onError: (err) => recordError("support", err),
});

async function handleSupportAdminCommand(sock, jid, m, text, norm) {
  try {
    const quotedId = m?.message?.extendedTextMessage?.contextInfo?.stanzaId;
    const quotedTicket = support.ticketForAdminMessage(quotedId);
    let match = String(text || "").match(/^\s*ענה\s+(\d{4,6})\s+([\s\S]+)$/);
    let id = match ? Number(match[1]) : quotedTicket;
    let body = match ? match[2] : quotedTicket ? String(text || "") : "";
    if ((match = norm.match(/^סגור פנייה (\d{4,6})$/))) {
      support.setStatus(Number(match[1]), "closed");
      await sock.sendMessage(jid, { text: `🔒 פנייה #${match[1]} נסגרה.` });
      return true;
    }
    if (norm === "פניות" || norm === "פניות פתוחות") {
      const open = support.adminTickets().filter((t) => t.status !== "closed").slice(0, 15);
      await sock.sendMessage(jid, {
        text: open.length
          ? `📩 *פניות פתוחות (${open.length})*\n\n${open.map((t) => `#${t.id} · ${t.name || driverName(t.phone)} · ${t.status === "answered" ? "נענתה" : "מחכה לתשובה"}\n${t.messages.at(-1)?.text.slice(0, 80)}`).join("\n\n")}\n\nלתשובה: *ענה 1001* ואחריו התשובה`
          : "📩 אין פניות פתוחות.",
      });
      return true;
    }
    if (!id || !body.trim()) return false;
    const r = await support.reply(id, body, { via: "whatsapp" });
    await sock.sendMessage(jid, { text: `✅ התשובה לפנייה #${id} נשלחה ל${r.ticket.name || "נהג"}: באפליקציה${r.whatsapp ? " ובוואטסאפ" : " (בוואטסאפ לא נשלחה)"}.` });
    return true;
  } catch (err) {
    if (!(err instanceof SupportError)) recordError("support_admin", err);
    await sock.sendMessage(jid, { text: `⚠️ ${err?.message || "משהו השתבש"}` });
    return true;
  }
}

// ==========================================
// הגרסה האחרונה של האפליקציה: public/app-version.json (מתעדכן עם כל שחרור)
// ==========================================
// בשרת הבוט רץ מתיקיית הפרויקט עצמה (public לידו), ובמחשב מתוך fixed-bot-server (public תיקייה אחת למעלה)
const APP_VERSION_FILES = [path.join(__dirname, "public", "app-version.json"), path.join(__dirname, "..", "public", "app-version.json")];
const APP_DOWNLOAD_URL = process.env.APP_DOWNLOAD_URL || "https://nsiot.vercel.app/nahagim.apk";
let latestAppCache = { at: 0, value: null };
function latestApp() {
  if (Date.now() - latestAppCache.at < 60 * 1000) return latestAppCache.value;
  let value = null;
  try {
    const file = APP_VERSION_FILES.find((f) => fs.existsSync(f));
    const info = JSON.parse(fs.readFileSync(file, "utf8"));
    if (/^\d+\.\d+\.\d+$/.test(info.version)) value = { version: info.version, notes: info.notes || [], url: APP_DOWNLOAD_URL };
  } catch (e) {}
  latestAppCache = { at: Date.now(), value };
  return value;
}
async function suggestAppUpdate(phone, update) {
  const notes = (update.notes || []).slice(0, 6).map((n) => `• ${n}`).join("\n");
  const sent = await sendToDriver(phone, {
    text: `📲 *גרסה חדשה של האפליקציה: ${update.version}*\n\n${notes ? `מה חדש:\n${notes}\n\n` : ""}מומלץ לעדכן (לא חובה):\n${update.url}`,
  }).catch(() => null);
  if (sent) recordEvent("system", `הצעת עדכון לגרסה ${update.version} נשלחה ל-${phone}`);
  return Boolean(sent);
}

// מעקב שימוש לאתר: כל דקה, מי מחפש ומה
// סטטוסים של הבוט: אנשי הקשר שיראו אותם, ומי צפה (status-tracker.js)
const statusTracker = createStatusTracker({ file: path.join(__dirname, "driver-app-data", "status-tracker.json"), onError: (err) => recordError("status_tracker", err) });
// משיכה חד-פעמית של כל אנשי הקשר של הבוט מוואטסאפ (וואטסאפ לא שולח אותם לבד לחיבור קיים).
// מאפסים רק את גרסת אוסף אנשי הקשר (critical_unblock_low) ומבקשים סנכרון - וואטסאפ מחזיר תמונה מלאה,
// ו-Baileys מוציא contacts.upsert לכל איש קשר. שום אוסף אחר לא נוגע. עד 3 ניסיונות אוטומטיים בסך הכל
const CONTACTS_COLLECTION = "critical_unblock_low";
let contactsSyncRunning = false;
async function syncBotContacts(sock, { manual = false } = {}) {
  if (contactsSyncRunning || !sock?.resyncAppState || !sock.authState?.keys) return { ok: false, error: "סנכרון כבר רץ או שהבוט לא מחובר" };
  const info = statusTracker.syncInfo();
  if (!manual && (info.doneAt || (info.attempts || 0) >= 3)) return { ok: false, skipped: true };
  if (manual && info.lastTryAt && Date.now() - info.lastTryAt < 10 * 60 * 1000) return { ok: false, error: "אפשר לסנכרן שוב בעוד כמה דקות" };
  contactsSyncRunning = true;
  const before = statusTracker.contacts().length;
  statusTracker.noteSync({ attempts: (info.attempts || 0) + 1, lastTryAt: Date.now() });
  try {
    await sock.authState.keys.set({ "app-state-sync-version": { [CONTACTS_COLLECTION]: null } });
    await Promise.race([
      sock.resyncAppState([CONTACTS_COLLECTION], false),
      new Promise((_, reject) => setTimeout(() => reject(new Error("סנכרון אנשי הקשר לקח יותר מדי זמן")), 90 * 1000)),
    ]);
    await new Promise((r) => setTimeout(r, 1500));
    const after = statusTracker.contacts().length;
    console.log(`📇 סנכרון אנשי קשר של הבוט: ${after} אנשי קשר (${after - before} חדשים)`);
    if (after > 0) statusTracker.noteSync({ doneAt: Date.now(), count: after });
    return { ok: true, contacts: after, added: after - before };
  } catch (err) {
    recordError("contacts_sync", err, { manual });
    return { ok: false, error: err.message };
  } finally {
    contactsSyncRunning = false;
  }
}

setMainSocketHook((sock) => {
  // דקה אחרי שהבוט מחובר, אם עוד לא נמשכו אנשי הקשר
  sock.ev.on("connection.update", ({ connection }) => {
    if (connection !== "open") return;
    setTimeout(() => {
      if (getMainBotSock() === sock) syncBotContacts(sock).catch(() => {});
    }, 60 * 1000).unref?.();
  });
  sock.ev.on("contacts.upsert", (list) => statusTracker.addContacts(list));
  sock.ev.on("contacts.update", (list) => statusTracker.addContacts(list));
  sock.ev.on("messaging-history.set", ({ contacts }) => statusTracker.addContacts(contacts));
  // צופה עם מזהה פרטי (LID) מתורגם למספר כשאפשר
  const toPhoneJid = async (jid) => {
    if (String(jid || "").endsWith("@lid")) {
      try {
        const pn = await sock.signalRepository?.lidMapping?.getPNForLID(jid);
        if (pn) return pn;
      } catch (e) {}
      const mapped = cleanPhone(jid);
      if (/^\d{9,13}$/.test(mapped) && mapped !== String(jid).split("@")[0]) return `${mapped}@s.whatsapp.net`;
    }
    return jid;
  };
  // צפייה בסטטוס: מזהים לפי מזהה ההודעה של הסטטוס (הצפייה יכולה להגיע מהצ'אט של הצופה, לא מ-status@broadcast)
  const viewerOf = (u) => u.receipt?.userJid || u.key?.participant || (u.key?.remoteJid !== "status@broadcast" ? u.key?.remoteJid : null);
  sock.ev.on("message-receipt.update", async (updates) => {
    const views = (updates || []).filter((u) => statusTracker.hasPost(u?.key?.id));
    if (!views.length) return;
    for (const u of views) {
      const who = await toPhoneJid(viewerOf(u));
      u.receipt = { ...(u.receipt || {}), userJid: who };
    }
    if (statusTracker.onReceipts(views)) console.log(`👁️ צפייה בסטטוס (${views.length})`);
  });
  sock.ev.on("messages.update", async (updates) => {
    const views = (updates || []).filter((u) => statusTracker.hasPost(u?.key?.id));
    if (!views.length) return;
    for (const u of views) u.key = { ...u.key, participant: await toPhoneJid(viewerOf(u)) };
    if (statusTracker.onMessageUpdates(views)) console.log(`👁️ צפייה בסטטוס (${views.length})`);
  });
  // אישורי קריאה גולמיים מוואטסאפ על הסטטוסים שלנו: לא תלויים באיך Baileys ממפה אותם לאירועים.
  // נרשם גם ללוג (מזהה + סוג), כדי לראות בדיוק מה מגיע
  sock.ws?.on?.("CB:receipt", async (node) => {
    try {
      const a = node?.attrs || {};
      const ids = [a.id, ...((node.content?.[0]?.content || []).filter((c) => c?.tag === "item").map((c) => c.attrs?.id))].filter(Boolean);
      const mine = ids.filter((id) => statusTracker.hasPost(id));
      if (!mine.length) {
        // צפייה בסטטוס של הבוט שלא ברשימה (הועלה מהטלפון לפני המעקב, או ישן): מוסיפים אותו לרשימה עם הצפייה
        if (a.from === "status@broadcast" && ["read", "played"].includes(a.type) && ids[0]) {
          statusTracker.addPost({ id: ids[0], kind: "text", preview: "סטטוס קודם (הועלה לפני המעקב)", at: Date.now(), source: "phone" });
          mine.push(...ids.filter((id) => statusTracker.hasPost(id)));
          console.log(`👁️ סטטוס לא מוכר קיבל צפייה - נוסף לרשימה (${String(ids[0]).slice(-10)})`);
        }
        if (!mine.length) return;
      }
      console.log(`👁️ אישור על סטטוס: type=${a.type || "delivery"} from=${String(a.from || "").slice(-18)} participant=${String(a.participant || "").slice(-18)} ids=${mine.length}`);
      if (!["read", "played", "read-self"].includes(a.type)) return;
      const raw = a.participant || (a.from !== "status@broadcast" ? a.from : null);
      const viewer = await toPhoneJid(raw);
      let added = 0;
      for (const id of mine) if (statusTracker.addView(id, viewer, Number(a.t) * 1000 || Date.now())) added++;
      if (added) console.log(`👁️ צפייה חדשה בסטטוס נספרה`);
    } catch (e) {}
  });
  // הודעת כפתורים שהטלפון של הנהג לא הצליח לפענח ("בהמתנה להודעה זו"): וואטסאפ שולח בקשת פענוח חוזר (retry).
  // Baileys שולח מחדש אוטומטית; אם זה לא עזר (בקשה שנייה, או שאין אישור מסירה תוך 25 שניות) -
  // שולחים לנהג את אותו תוכן כטקסט רגיל, כדי ששום הודעה לא תישאר תקועה
  const sendInteractiveFallback = async (id, why) => {
    const entry = recentInteractive.get(id);
    if (!entry || entry.fallbackSent || getMainBotSock() !== sock) return;
    entry.fallbackSent = true;
    try {
      const sent = await sock.sendMessage(entry.jid, { text: entry.text });
      const alert = sentAlertsCache.get(id);
      if (alert && sent?.key?.id) sentAlertsCache.set(sent.key.id, { ...alert, msgId: sent.key.id });
      console.log(`📨 [כפתורים] הודעה ${id} לא פוענחה אצל ${entry.jid} (${why}) - נשלחה שוב כטקסט רגיל`);
      recordEvent("system", `הודעת כפתורים לא נפתחה אצל נהג - נשלחה שוב כטקסט (${why})`);
    } catch (err) {
      recordError("interactive_fallback", err, { id });
    }
  };
  sock.ws?.on?.("CB:receipt", (node) => {
    try {
      const a = node?.attrs || {};
      if (!a.id || !recentInteractive.has(a.id)) return;
      const entry = recentInteractive.get(a.id);
      if (a.type === "retry") {
        const retry = (node.content || []).find((c) => c?.tag === "retry");
        const count = Number(retry?.attrs?.count || 1);
        console.log(`🔁 [כפתורים] בקשת פענוח חוזר להודעה ${a.id} מ-${a.from}${a.participant ? ` (${a.participant})` : ""} - ניסיון ${count}${retry?.attrs?.error ? ` | קוד שגיאה ${retry.attrs.error}` : ""}`);
        entry.retryAt = Date.now();
        // רק אישור מאותו מכשיר שביקש (הטלפון של הנהג) נחשב כ"נפתחה". אישורים ממכשירים מקושרים אחרים של הנהג
        // (למשל המכשיר שלו בשרת שלנו, שמאשר מיד) סימנו בטעות "נמסרה", ולכן הטקסט החלופי לא נשלח אף פעם
        entry.retryDevice = `${a.from}|${a.participant || ""}`;
        if (count >= 2) return sendInteractiveFallback(a.id, `בקשה ${count}`);
        setTimeout(() => {
          if (!entry.deliveredAfterRetry) sendInteractiveFallback(a.id, "אין אישור מסירה אחרי שליחה מחדש");
        }, 25 * 1000).unref?.();
      } else if (entry.retryAt && `${a.from}|${a.participant || ""}` === entry.retryDevice && (!a.type || a.type === "read" || a.type === "read-self" || a.type === "played")) {
        entry.deliveredAfterRetry = true;
        console.log(`✅ [כפתורים] הודעה ${a.id} נפתחה אצל הנהג אחרי שליחה מחדש (${Math.round((Date.now() - entry.retryAt) / 1000)} שנ')`);
      }
    } catch (e) {}
  });
  // סטטוס שהועלה מהטלפון של הבוט מגיע לבוט כהודעה שלו ב-status@broadcast: גם הוא נכנס לרשימה (צפיות ומחיקה)
  sock.ev.on("messages.upsert", ({ messages }) => {
    for (const m of messages || []) {
      if (m?.key?.remoteJid !== "status@broadcast" || !m.key.fromMe || !m.message || m.message.protocolMessage) continue;
      const msg = m.message;
      const kind = msg.imageMessage ? "image" : msg.videoMessage ? "video" : msg.audioMessage ? "audio" : "text";
      const preview = msg.conversation || msg.extendedTextMessage?.text || msg.imageMessage?.caption || msg.videoMessage?.caption || "";
      statusTracker.addPost({ id: m.key.id, key: m.key, kind, preview, at: Number(m.messageTimestamp) * 1000 || Date.now(), source: "phone" });
    }
  });
});

// מחיקת סטטוס מהאתר: הודעת מחיקה לאותו קהל שראה אותו (אנשי הקשר + הנהגים + הבוט)
function statusAudience() {
  const usersNow = loadUsersData();
  const botPhone = cleanPhone(usersNow.botPhone || getMainBotSock()?.user?.id || "");
  const audience = [...new Set([
    ...(usersNow.approvedUsers || []).map((u) => cleanPhone(u.phone)),
    ...(usersNow.pendingUsers || []).map((u) => cleanPhone(u.phone)),
    ...statusTracker.contacts(),
  ])].filter((p) => /^\d{9,13}$/.test(p) && p !== botPhone).slice(0, MAX_AUDIENCE);
  return { audience, botPhone };
}
async function deleteStatus(id) {
  const sock = getMainBotSock();
  if (!sock || !getMainBotStatus().connected) throw new Error("הבוט הראשי לא מחובר");
  if (!statusTracker.hasPost(id)) throw new Error("הסטטוס לא נמצא");
  const { audience, botPhone } = statusAudience();
  const statusJidList = [...audience.map((p) => `${p}@s.whatsapp.net`), ...(botPhone ? [`${botPhone}@s.whatsapp.net`] : [])];
  // וואטסאפ מזהה את שולח הסטטוס לפעמים לפי המספר ולפעמים לפי המזהה הפנימי (LID).
  // שולחים מחיקה בכל הצורות: מחיקה שלא תואמת פשוט לא עושה כלום
  const meJid = `${String(sock.user?.id || botPhone).split("@")[0].split(":")[0]}@s.whatsapp.net`;
  const meLid = sock.user?.lid ? `${String(sock.user.lid).split("@")[0].split(":")[0]}@lid` : null;
  const stored = statusTracker.keyOf(id)?.participant || null;
  const participants = [...new Set([stored, meJid, meLid].filter(Boolean)), undefined];
  let sent = 0;
  for (const participant of participants) {
    try {
      await sock.sendMessage("status@broadcast", { delete: { remoteJid: "status@broadcast", fromMe: true, id, ...(participant ? { participant } : {}) } }, { statusJidList });
      sent++;
    } catch (err) {
      console.error(`מחיקת סטטוס (${participant || "בלי שולח"}) נכשלה:`, err.message);
    }
  }
  // דרך נוספת: הודעת מחיקה ישירה בלי סימון "עריכה" (edit=7), כמו שחלק מגרסאות וואטסאפ שולחות למחיקת סטטוס
  try {
    const { proto } = await import("@whiskeysockets/baileys");
    const key = { remoteJid: "status@broadcast", fromMe: true, id };
    await sock.relayMessage("status@broadcast", { protocolMessage: { key, type: proto.Message.ProtocolMessage.Type.REVOKE } }, { statusJidList });
    sent++;
  } catch (err) {
    console.error("מחיקת סטטוס בדרך הישירה נכשלה:", err.message);
  }
  if (!sent) throw new Error("שליחת המחיקה לוואטסאפ נכשלה");
  statusTracker.markDeleted(id);
  console.log(`🗑️ סטטוס ${id} - נשלחו ${sent} הודעות מחיקה ל-${statusJidList.length} אנשי קשר (שולח: ${participants.map((p) => (p ? p.split("@")[1] : "ללא")).join(",")})`);
  recordEvent("broadcast", "סטטוס נמחק מהאתר");
  return { ok: true };
}

const usage = createUsageLog({ file: path.join(__dirname, "driver-app-data", "usage-log.json"), onError: (err) => recordError("usage_log", err) });
setInterval(() => {
  try {
    usage.sample(getAllUserSearches());
  } catch (err) {
    recordError("usage_sample", err);
  }
}, 60 * 1000).unref?.();
// חיפוש שזז עם הנהג, והטלפון הפסיק לשלוח מיקום: בלי הודעה הנהג היה מחכה לנסיעות שלא יגיעו
const lostLocations = createLiveWatch();
export async function checkLiveLocations(now = Date.now()) {
  for (const { phone } of lostLocations(getAllUserSearches(), now)) {
    recordEvent("command", `חיפוש בזמן אמת בלי מיקום עדכני: ${phone}`);
    await sendToDriver(phone, ui.liveLocationLostCard()).catch(() => null);
  }
}
setInterval(() => checkLiveLocations().catch((err) => recordError("live_location", err)), 60 * 1000).unref?.();
const driverName = (phone) => {
  const p = cleanPhone(phone);
  return (loadUsersData().approvedUsers || []).find((u) => cleanPhone(u.phone) === p)?.name || "נהג";
};
// הנהגים שהמנוי חל עליהם: מאושרים עם מספר אמיתי, בלי המנהל והבוט
function billablePhones() {
  const data = loadUsersData();
  const skip = new Set([cleanPhone(data.adminPhone), cleanPhone(data.botPhone)]);
  const out = new Set();
  for (const u of data.approvedUsers || []) {
    const p = billingPhone(u.phone);
    if (p && !skip.has(p)) out.add(p);
  }
  return [...out];
}

function unwrapMessage(message) {
  let msg = message || {};
  for (let i = 0; i < 4; i++) {
    const inner = msg.ephemeralMessage?.message || msg.viewOnceMessage?.message || msg.viewOnceMessageV2?.message;
    if (!inner) break;
    msg = inner;
  }
  return msg;
}

// כרטיס לנהג: הנוסח מהגדרות המנוי, וכפתורים למנוי / שילמתי
function billingCard(kind, phone) {
  const text = billing.text(kind, phone, { name: driverName(phone) });
  const buttons = ["expired", "reminder", "payInfo"].includes(kind)
    ? [{ id: "שילמתי", text: "✅ שילמתי" }, { id: "מנוי", text: "💳 המנוי שלי" }]
    : [];
  return { text, buttons };
}

async function sendBillingToDriver(phone, kind) {
  const sock = getMainBotSock();
  if (!sock || !getMainBotStatus().connected) return false;
  await sendCard(sock, getDestinationJid(phone), billingCard(kind, phone));
  return true;
}

function claimAdminCard(claim) {
  const v = billing.get(claim.phone);
  const lines = [
    `💳 *תשלום לאישור #${claim.id}*`,
    `👤 ${claim.name || driverName(claim.phone)} · ${billingLocal(claim.phone)}`,
    `📋 ${v.label}${v.endText ? ` · עד ${v.endText}` : ""}`,
    `💰 ${v.price} ₪`,
    claim.hasImage ? "📸 הצילום בהודעה למעלה"
      : claim.source === "app" ? "📱 לחץ \"שילמתי\" באפליקציה. ביקשתי ממנו צילום מסך"
        : "💬 כתב \"שילמתי\". ביקשתי ממנו צילום מסך",
    "",
    "✅ אישור מאריך בחודש מהמאוחר מבין היום לסוף המנוי.",
  ];
  return {
    text: lines.join("\n"),
    buttons: [
      { id: `אשר תשלום ${claim.id}`, text: "✅ אשר" },
      { id: `דחה תשלום ${claim.id}`, text: "❌ דחה" },
    ],
  };
}

// "שילמתי" מהאפליקציה: הודעה למנהל
async function notifyAdminOfClaim(claim, forwardMsg = null) {
  const sock = getMainBotSock();
  if (!sock || !getMainBotStatus().connected) {
    // הבוט מנותק: הבקשה מגיעה לקבוצת התיקונים דרך נהג מחובר, והאישור נעשה באתר
    return await sendBugReportToGroup(null, `${claimAdminCard(claim).text}\n\n_הבוט מנותק, אפשר לאשר מהאתר._`);
  }
  const jid = adminJid();
  if (forwardMsg) {
    try {
      await sock.sendMessage(jid, { forward: forwardMsg });
    } catch (e) {
      console.log(`⚠️ [מנוי] העברת הצילום למנהל נכשלה: ${e?.message}`);
    }
  }
  await sendCard(sock, jid, claimAdminCard(claim));
  recordEvent("billing", `בקשת תשלום #${claim.id} מ-${claim.phone} (${claim.source === "app" ? "אפליקציה" : "צילום"})`);
  return true;
}

async function handlePaymentImage(sock, m, jid, senderPhone, pushName) {
  if (!billing.expectsPayment(senderPhone)) return false;
  const { claim, isNew } = billing.addClaim(senderPhone, { name: driverName(senderPhone) || pushName, kind: "image" });
  // כל צילום עובר למנהל מיד, עם אשר / דחה (גם כשהבקשה נפתחה ב"שילמתי")
  await notifyAdminOfClaim(claim, m);
  if (isNew || claim.count === 2) await sendCard(sock, jid, { text: billing.text("received", senderPhone) });
  return true;
}

async function handleBillingDriverCommand(sock, jid, phone, norm, pushName) {
  if (["מנוי", "המנוי שלי", "חידוש", "חדש מנוי", "חידוש מנוי", "תשלום מנוי", "לחדש"].includes(norm)) {
    if (!billing.settings().enabled) {
      await sendCard(sock, jid, { text: "ℹ️ כרגע אין מנוי בתשלום. הבוט פתוח לכולם 🚖" });
      return true;
    }
    const v = billing.ensure(phone);
    if (v.status === "exempt") {
      await sendCard(sock, jid, { text: "✅ החשבון שלך פטור מתשלום. נסיעות טובות 🚖" });
      return true;
    }
    billing.markIntent(phone);
    await sendCard(sock, jid, billingCard("payInfo", phone));
    return true;
  }
  if (["שילמתי", "שילמתי מנוי", "העברתי", "שלמתי", "שולם"].includes(norm)) {
    if (!billing.settings().enabled) return false;
    if (billing.get(phone).status === "exempt") {
      await sendCard(sock, jid, { text: "✅ החשבון שלך פטור מתשלום. נסיעות טובות 🚖" });
      return true;
    }
    // המנהל מקבל מיד, עם אשר / דחה. הצילום שיגיע אחר כך מצטרף לאותה בקשה
    const { claim, isNew } = billing.addClaim(phone, { name: driverName(phone) || pushName, kind: "said" });
    if (isNew) await notifyAdminOfClaim(claim);
    await sendCard(sock, jid, { text: "📸 תודה! עכשיו שלחו לכאן *צילום מסך* של התשלום. המנהל כבר קיבל הודעה, ונאשר בהקדם." });
    return true;
  }
  if (["בלי סיכום", "בטל סיכום", "הפסק סיכום", "בלי סיכום שבועי"].includes(norm)) {
    driverApp.setWeeklyOff(phone, true);
    await sendCard(sock, jid, { text: "🔕 הסיכום השבועי כבוי. להחזרה: *עם סיכום*" });
    return true;
  }
  if (["עם סיכום", "הפעל סיכום", "סיכום פועל"].includes(norm)) {
    driverApp.setWeeklyOff(phone, false);
    await sendCard(sock, jid, { text: "🔔 הסיכום השבועי פועל. מגיע בכל יום ראשון בבוקר." });
    return true;
  }
  if (["סיכום שבועי", "השבוע", "סיכום", "סיכום השבוע"].includes(norm)) {
    const week = driverApp.weekStats(phone);
    const body = week && buildWeeklySummaryText({ days: week.days, rides: week.rides, publish: week.publish });
    await sendCard(sock, jid, { text: body ? body.replace("הסיכום השבועי שלך", "השבוע שלך עד עכשיו") : "📊 השבוע עוד לא היו נסיעות. בהצלחה! 🚖" });
    return true;
  }
  return false;
}

// "נוסח התראה" = איך נראות ההתראות שהנהג מקבל. "נוסח פרסום" = איך נראית נסיעה שהוא מפיץ לקבוצות
// עמלת הסדרן ("תותים") על נסיעה שלקחת. נשמר על אותה נסיעה כמו באפליקציה, ונספר בסיכומים
const feeWaiting = new Map(); // נהג -> { alertId, until }: אחרי "סכום או אחוז אחר" ההודעה הבאה היא הסכום
const FEE_WAIT_MS = 15 * 60 * 1000;
// רק "תותים": "עמלה 6" / "עמלה 10%" תפוסות להגדרות ההפצה (העמלה שהנהג מקבל כשהוא נותן נסיעה)
const FEE_DEFAULT_RE = /^תותים\s+(?:קבוע|קבועים|ברירת מחדל)\s*:?\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:%|אחוז(?:ים)?)?$/;
const FEE_TYPED_RE = /^תותים\s*:?\s*(.+)$/;
const MONTH_WORDS = new Set(["החודש", "סיכום חודשי", "סיכום החודש", "הכנסות", "ההכנסות שלי", "כמה עשיתי", "כמה עשיתי החודש"]);

async function handleFeeCommand(sock, jid, phone, text) {
  const raw = String(text || "").trim();
  if (!raw) return false;
  const norm = normalizeText(raw);
  const waiting = feeWaiting.get(phone);
  feeWaiting.delete(phone); // רק ההודעה הבאה. כל הודעה אחרת מבטלת את ההמתנה

  const save = async (alertId, fee) => {
    if (!alertId) {
      await sendCard(sock, jid, ui.rideOutcomeMissingCard());
      return true;
    }
    let info = null;
    try {
      info = driverApp.setFeeByAlert(phone, alertId, fee);
    } catch (err) {
      await sendCard(sock, jid, { text: `⚠️ ${err.message}` });
      return true;
    }
    if (!info) {
      await sendCard(sock, jid, { text: "⌛ לא מצאתי את הנסיעה הזו. אפשר לעדכן עמלה ב\"הנסיעות שלי\" באפליקציה." });
      return true;
    }
    await sendCard(sock, jid, ui.rideFeeSavedCard(info));
    recordEvent("command", `נהג ${phone} עדכן עמלה לסדרן: ${info.label}`);
    return true;
  };
  const askOther = async (alertId) => {
    if (!alertId) return save(null);
    feeWaiting.set(phone, { alertId, until: Date.now() + FEE_WAIT_MS });
    await sendCard(sock, jid, ui.rideFeeOtherCard());
    return true;
  };

  // כפתורים: המזהה של הנסיעה בתוך הכפתור, כך שאפשר לחזור לכרטיס ישן ולשנות
  if (raw.startsWith(ui.FEE.pct)) {
    const m = raw.slice(ui.FEE.pct.length).match(/^(\d+(?:\.\d+)?):(.+)$/);
    if (m) return save(m[2], { pct: Number(m[1]) });
  }
  if (raw.startsWith(ui.FEE.none)) return save(raw.slice(ui.FEE.none.length), { none: true });
  if (raw.startsWith(ui.FEE.other)) return askOther(raw.slice(ui.FEE.other.length));

  // ההודעה שאחרי "סכום או אחוז אחר": "20", "15%", "בלי"
  if (waiting && waiting.until > Date.now()) {
    const fee = parseFeeInput(raw.replace(/^תותים\s*:?\s*/, ""));
    if (fee) return save(waiting.alertId, fee);
  }

  if (ui.FEE_WORDS.none.includes(norm)) return save(latestClaimedAlertId(phone), { none: true });
  if (ui.FEE_WORDS.other.includes(norm)) return askOther(latestClaimedAlertId(phone));
  const def = raw.match(FEE_DEFAULT_RE);
  if (def) {
    try {
      const pct = driverApp.setDefaultFee(phone, Number(def[1].replace(",", ".")));
      await sendCard(sock, jid, ui.feeDefaultSetCard(pct));
    } catch (err) {
      await sendCard(sock, jid, { text: `⚠️ ${err.message}` });
    }
    return true;
  }
  const typed = raw.match(FEE_TYPED_RE);
  if (typed) {
    const fee = parseFeeInput(typed[1].trim());
    if (fee) return save(latestClaimedAlertId(phone), fee);
  }
  if (MONTH_WORDS.has(norm)) {
    const stats = driverApp.monthStats(phone);
    await sendCard(sock, jid, ui.monthMoneyCard(stats));
    return true;
  }
  return false;
}

async function handleStyleCommand(sock, jid, phone, text) {
  const m = String(text || "").match(/^\s*נוסח\s+(התראה|התראות|פרסום|הפצה לקבוצות)\s*:?\s*([\s\S]*)$/);
  if (!m) return false;
  const key = m[1].startsWith("התרא") ? "alert" : "post";
  const word = key === "alert" ? "נוסח התראה" : "נוסח פרסום";
  const fields = (key === "alert" ? ALERT_FIELDS : POST_FIELDS).map((f) => `{${f}}`).join(" ");
  const body = m[2].trim();
  try {
    if (body) driverApp.setStyle(phone, { [key]: body });
    const state = driverApp.styleState(phone);
    const custom = Boolean(state[key]);
    const title = !body
      ? `✏️ *${word}* (${custom ? "הנוסח שלך" : "המראה הרגיל"})`
      : custom ? "✅ *הנוסח נשמר.* מעכשיו כך זה ייראה:" : "↩️ *חזרת למראה הרגיל:*";
    await sendCard(sock, jid, {
      text:
        `${title}\n\n${state.preview[key]}\n\n` +
        `לשינוי: כתוב *${word}* ובשורות הבאות את הנוסח שלך.\n` +
        `שדות: ${fields} (חובה {נסיעה}). שורה עם שדה ריק לא נשלחת.\n` +
        `לחזרה למראה הרגיל: *${word} רגיל*`,
    });
  } catch (err) {
    await sendCard(sock, jid, { text: `⚠️ ${err.message}` });
  }
  return true;
}

async function handleBillingAdminCommand(sock, jid, m, text, norm, adminPhone) {
  const reply = (body) => sock.sendMessage(jid, { text: body }, { quoted: m });
  const by = billingLocal(adminPhone);
  const raw = String(text || "").trim();
  const phoneArg = (s) => {
    const p = billingPhone(String(s || "").replace(/\s+/g, ""));
    if (!p) throw new BillingError(400, "מספר טלפון לא תקין");
    return p;
  };
  const line = (v) => `${v.label}${v.endText ? ` · עד ${v.endText}` : ""}`;
  try {
    let mm;
    if ((mm = norm.match(/^(אשר|דחה) תשלום (\d+)(?: (\d{1,4}))?$/))) {
      if (mm[1] === "אשר") {
        const res = billing.approveClaim(Number(mm[2]), { by, amount: mm[3] ? Number(mm[3]) : undefined });
        await sendBillingToDriver(res.claim.phone, "paid").catch(() => false);
        await reply(`✅ תשלום #${res.claim.id} אושר. ${driverName(res.claim.phone)}: ${line(res.view)} (${res.payment.amount} ₪)`);
        recordEvent("billing", `אושר תשלום #${res.claim.id} של ${res.claim.phone}`);
      } else {
        const res = billing.rejectClaim(Number(mm[2]), { by });
        await sendBillingToDriver(res.claim.phone, "rejected").catch(() => false);
        await reply(`❌ תשלום #${res.claim.id} נדחה. הנהג קיבל הודעה.`);
        recordEvent("billing", `נדחה תשלום #${res.claim.id} של ${res.claim.phone}`);
      }
      return true;
    }
    if (norm === "חיוב פועל" || norm === "חיוב כבוי") {
      const s = billing.setSettings({ enabled: norm === "חיוב פועל" });
      await reply(s.enabled
        ? `💳 החיוב פועל. ${s.price} ₪ לחודש, ${s.trialDays} ימי ניסיון לנהג בלי מנוי.`
        : "⏸️ החיוב כבוי. אף נהג לא נחסם ולא נשלחות תזכורות.");
      return true;
    }
    if (norm === "מנויים") {
      const s = billing.settings();
      const sum = billing.summary(billablePhones());
      const pending = billing.claims({ pendingOnly: true }).slice(0, 8);
      let body = `💳 *מנויים* · החיוב ${s.enabled ? "פועל" : "כבוי"}\n`;
      body += `פעיל ${sum.counts.active} · ניסיון ${sum.counts.trial} · הסתיים ${sum.counts.expired} · פטור ${sum.counts.exempt} · חינם ${sum.counts.free}\n`;
      body += `💰 החודש: ${sum.monthIncome} ₪`;
      if (sum.soon.length) body += `\n\n⏰ *מסתיים בקרוב:*\n${sum.soon.slice(0, 10).map((v) => `• ${driverName(v.phone)} ${billingLocal(v.phone)} · ${v.endText}`).join("\n")}`;
      if (pending.length) body += `\n\n📸 *מחכים לאישור:*\n${pending.map((c) => `• #${c.id} ${c.name || driverName(c.phone)} ${billingLocal(c.phone)}`).join("\n")}\nלאישור: *אשר תשלום 12*`;
      await reply(body);
      return true;
    }
    if ((mm = raw.match(/^מנוי\s+([0-9+\s-]{9,16})$/))) {
      const v = billing.get(phoneArg(mm[1]));
      const last = v.lastPayment ? `\nתשלום אחרון: ${v.lastPayment.amount} ₪ · ${new Date(v.lastPayment.at).toLocaleDateString("he-IL", { timeZone: "Asia/Jerusalem" })}` : "";
      await reply(`💳 ${driverName(v.phone)} ${billingLocal(v.phone)}\n${line(v)} · ${v.price} ₪${last}`);
      return true;
    }
    if ((mm = raw.match(/^(?:שולם|שילם)\s+([0-9+\s-]{9,16}?)(?:\s+(\d{1,4}))?(?:\s+(ביט|פייבוקס|מזומן|העברה))?$/))) {
      const methodByName = Object.fromEntries(Object.entries(PAY_METHOD_LABELS).map(([k, label]) => [label, k]));
      const { payment, view } = billing.recordPayment(phoneArg(mm[1]), {
        amount: mm[2] ? Number(mm[2]) : undefined,
        method: mm[3] ? methodByName[mm[3]] : "bit",
        by,
        note: "מהוואטסאפ",
      });
      await sendBillingToDriver(view.phone, "paid").catch(() => false);
      await reply(`✅ נרשם תשלום ${payment.amount} ₪. ${driverName(view.phone)}: ${line(view)}`);
      return true;
    }
    if ((mm = raw.match(/^הארך\s+([0-9+\s-]{9,16}?)\s+(\d{1,3})(?:\s*ימים)?$/))) {
      const v = billing.extend(phoneArg(mm[1]), { days: Number(mm[2]) });
      await reply(`➕ הוארך ב-${mm[2]} ימים. ${driverName(v.phone)}: ${line(v)}`);
      return true;
    }
    if ((mm = raw.match(/^(פטור|חינם)\s+([0-9+\s-]{9,16})$/))) {
      const v = billing.setPlan(phoneArg(mm[2]), mm[1] === "פטור" ? "exempt" : "free", { by });
      await reply(`✅ ${driverName(v.phone)}: ${v.label}. לא ייחסם.`);
      return true;
    }
    if ((mm = raw.match(/^תזכורת\s+([0-9+\s-]{9,16})$/))) {
      const p = phoneArg(mm[1]);
      const v = billing.get(p);
      const ok = await sendBillingToDriver(p, v.status === "expired" ? "expired" : "payInfo");
      await reply(ok ? `📨 נשלחו פרטי התשלום ל${driverName(p)}.` : "⚠️ הבוט לא מחובר כרגע.");
      return true;
    }
    return false;
  } catch (err) {
    if (!(err instanceof BillingError)) recordError("billing_admin", err);
    await reply(`⚠️ ${err instanceof BillingError ? err.message : "משהו השתבש"}`);
    return true;
  }
}

// תזכורות מנוי: כל שעה בין 9:00 ל-21:00
cron.schedule("5 9-21 * * *", async () => {
  try {
    const sock = getMainBotSock();
    if (!sock || !getMainBotStatus().connected) return;
    for (const { phone, kind } of billing.due(billablePhones())) {
      try {
        await sendBillingToDriver(phone, kind);
        if (kind === "expired") await sock.sendMessage(adminJid(), { text: `⌛ המנוי של ${driverName(phone)} (${billingLocal(phone)}) הסתיים.` });
        recordEvent("billing", `נשלח ${kind} ל-${phone}`);
      } catch (e) {
        console.error(`מנוי: שליחה ל-${phone} נכשלה:`, e.message);
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
  } catch (err) {
    recordError("billing_tick", err);
  }
}, { timezone: "Asia/Jerusalem" });

// סיכום שבועי: יום ראשון 9:00, על השבוע שהסתיים. נהג בלי פעילות לא מקבל
cron.schedule("0 9 * * 0", async () => {
  const sock = getMainBotSock();
  if (!sock || !getMainBotStatus().connected) return;
  let sent = 0;
  for (const phone of billablePhones()) {
    try {
      if (driverApp.isWeeklyOff(phone) || billing.isBlocked(phone)) continue;
      const week = driverApp.weekStats(phone, { previous: true });
      const body = week && buildWeeklySummaryText({ days: week.days, rides: week.rides, publish: week.publish });
      if (!body) continue;
      await sendCard(sock, getDestinationJid(phone), { text: body });
      sent++;
    } catch (e) {
      console.error(`סיכום שבועי ל-${phone} נכשל:`, e.message);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  recordEvent("system", `סיכום שבועי נשלח ל-${sent} נהגים`);
}, { timezone: "Asia/Jerusalem" });

// סיכום שבועי למנהל: כמה כל נהג חיפש, קיבל וביקש. נשלח רק לקבוצת התיקונים, מהבוט הראשי.
// ראשון 9:15. אם הבוט לא היה מחובר מנסים שוב כל שעה, ופעם אחת בלבד לכל שבוע
const WEEKLY_ADMIN_FILE = path.join(__dirname, "driver-app-data", "weekly-admin.json");
async function sendWeeklyAdminSummary() {
  const sock = getMainBotSock();
  if (!sock || !getMainBotStatus().connected) return;
  const days = weekDays(Date.now(), { previous: true });
  let last = "";
  try {
    last = JSON.parse(fs.readFileSync(WEEKLY_ADMIN_FILE, "utf8")).week;
  } catch {} // עוד לא נשלח אף סיכום
  if (last === days[0]) return;
  const before = weekDays(Date.parse(`${days[0]}T12:00:00Z`), { previous: true });
  const sessions = usage._state.sessions;
  const phones = new Set([...billablePhones(), ...sessions.filter((s) => s.startedAt > Date.now() - 16 * 24 * 60 * 60 * 1000).map((s) => s.phone)]);
  const { adminPhone, botPhone } = loadUsersData();
  // מספר הניהול והבוט לא נהגים (כמו ב-billablePhones), גם אם נדלק אצלם חיפוש
  const notDrivers = [adminPhone, botPhone].map((p) => cleanPhone(p));
  const drivers = [...phones].filter((p) => !notDrivers.includes(cleanPhone(p))).map((phone) => {
    const name = driverName(phone);
    return {
      phone,
      name: name !== "נהג" ? name : `נהג …${String(phone).slice(-4)}`,
      rides: driverApp.requestedRides(phone),
    };
  });
  const text = weeklyAdminText(weeklyAdminStats({ days, sessions, drivers }), weeklyAdminStats({ days: before, sessions, drivers }));
  await sock.sendMessage(BUG_REPORT_GROUP_JID, { text });
  fs.writeFileSync(WEEKLY_ADMIN_FILE, JSON.stringify({ week: days[0] }));
  recordEvent("system", "סיכום שבועי של כל הנהגים נשלח לקבוצת התיקונים");
}
cron.schedule("15 9-21 * * 0", () => sendWeeklyAdminSummary().catch((err) => recordError("weekly_admin", err)), { timezone: "Asia/Jerusalem" });
// סוף הסיכום למנהל

// עמלות הפצה: תזכורת אוטומטית (רק למי שהפעיל, פעם אחת לכל עמלה) כל יום ב-11:00
cron.schedule("0 11 * * *", async () => {
  try {
    const out = await publisher.autoRemindTick();
    const total = out.reduce((a, x) => a + x.sent, 0);
    for (const { phone, sent } of out) {
      sendToDriver(phone, { text: `🔔 שלחתי תזכורת עדינה על עמלה ל-${sent} נהגים שלא שילמו.\nלרשימה: *עמלות*` }).catch(() => {});
    }
    if (total) recordEvent("system", `תזכורות עמלה אוטומטיות: ${total}`);
  } catch (err) {
    recordError("fee_remind", err);
  }
}, { timezone: "Asia/Jerusalem" });

// סיכום עמלות חודשי: ב-1 לחודש ב-9:30, על החודש שהסתיים. רק לנהגים שהיו להם עמלות
cron.schedule("30 9 1 * *", async () => {
  if (!getMainBotStatus().connected) return;
  let sent = 0;
  for (const phone of publisher.feeDrivers()) {
    try {
      if (billing.isBlocked(phone)) continue;
      const fees = publisher.feesOf(phone);
      if (!fees.previous.count && !fees.unpaidCount) continue;
      let text = ui.feeMonthText(fees.previous, { title: `סיכום העמלות שלך · ${ui.monthName(fees.previous.month)}` });
      if (fees.unpaidCount) text += `\n\n⏳ *סך הכול לא שולם:* ${fees.unpaidSum} ₪ (${fees.unpaidCount})`;
      await sendToDriver(phone, { text, buttons: [{ id: "עמלות", text: "💰 מי שילם" }] });
      sent++;
    } catch (e) {
      console.error(`סיכום עמלות ל-${phone} נכשל:`, e.message);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  recordEvent("system", `סיכום עמלות חודשי נשלח ל-${sent} נהגים`);
}, { timezone: "Asia/Jerusalem" });

// ==========================================
// כלים לרשימות ההפצה בבוט (הכול זמין גם באפליקציה):
// "סדר הפצה ב" · "העבר בהפצה ב 5 ל 1" · "העבר 3 מהפצה להפצה ב" · "מהירות הפצה מהיר"
// "שינויים בהפצה" · "החזר שינוי 2" · "חסום קבוצה 4" / "פתח קבוצה 4" · "מועדף 050..." / "מועדפים"
// ==========================================
// חסימת סדרן / תחנה: הנסיעות שלהם לא מגיעות, לא בוואטסאפ ולא באפליקציה.
// "🚫 חסום את הסדרן" בתפריט של התראה · "חסום סדרן" בציטוט · "חסום סדרן 050..." · "חסום תחנה <שם>"
// "בטל חסימה 050..." / "בטל חסימה <שם>" · "חסומים"
// המספר של הסדרן בהתראה: המספר לבקשה שכתוב בנסיעה, ואם אין, מי ששלח (כמו "contact" באפליקציה)
function alertDispatcher(info) {
  const raw = info?.rawText || info?.rideData?.rawText || info?.cleanedText || "";
  const phone = normalizeMobile(extractRequestPhone(raw)) || normalizeMobile(info?.senderPhone || info?.rideData?.senderPhone);
  const name = String(info?.senderName || info?.rideData?.senderName || "").trim();
  return { phone, name: name && name !== "סדרן" && !/^סדרן ב/.test(name) ? name : "" };
}
async function handleDispatcherBlock(sock, jid, rawPhone, text, norm, m) {
  const phone = cleanPhone(rawPhone);
  const reply = (body) => sendCard(sock, jid, { text: body });
  const raw = String(text || "").trim();
  const undoHint = (value) => `לביטול: *בטל חסימה ${value}*\nכל החסימות: *חסומים*`;
  try {
    let mm;
    const tappedId = raw.startsWith(BLOCK_DISPATCHER_PREFIX) ? raw.slice(BLOCK_DISPATCHER_PREFIX.length) : null;
    if (tappedId || norm === "חסום סדרן" || norm === "חסום את הסדרן") {
      const quoted = m?.message?.extendedTextMessage?.contextInfo?.stanzaId;
      const info = sentAlertsCache.get(tappedId || quoted || "");
      if (!info) {
        await reply(tappedId
          ? "⌛ ההתראה הזו ישנה מדי ואני כבר לא יודע מי הסדרן. כתוב *חסום סדרן 050...* עם המספר שלו."
          : "כדי לחסום סדרן: השב *חסום סדרן* בציטוט של התראה על נסיעה, או כתוב *חסום סדרן 050...*.\nתחנה: *חסום תחנה* ושם התחנה.");
        return true;
      }
      const who = alertDispatcher(info);
      if (who.phone) {
        driverApp.setDispatcherBlocked(phone, "phone", who.phone, true);
        const shown = formatIsraeliPhone(who.phone);
        await reply(`🚫 *חסמתי את הסדרן* ${who.name ? `${who.name} · ` : ""}${shown}\nנסיעות ממנו לא יגיעו יותר, לא כאן ולא באפליקציה.\n\n${undoHint(shown.replace(/\D/g, ""))}`);
      } else if (who.name && looksLikeStation(who.name)) {
        const saved = driverApp.setDispatcherBlocked(phone, "station", who.name, true);
        await reply(`🚫 לסדרן הזה אין מספר, אז חסמתי לפי השם: *${saved}*\nנסיעות שנשלחות בשם הזה או שכתוב בהן לא יגיעו יותר.\n\n${undoHint(saved)}`);
      } else if (who.name) {
        // שם פרטי ("דוד") לא נחסם אוטומטית: הוא היה חוסם גם נסיעות שהמילה כתובה בהן, כמו "דוד המלך"
        await reply(`לסדרן הזה אין מספר, והשם שלו (*${who.name}*) נראה כמו שם פרטי, אז לא חסמתי כדי לא לחסום נסיעות אחרות בטעות.\nאם זה שם של תחנה, כתוב *חסום תחנה ${who.name}*. אם יש לך את המספר שלו: *חסום סדרן 050...*`);
        return true;
      } else {
        await reply("לא מצאתי בנסיעה הזו מספר או שם של סדרן. כתוב *חסום סדרן 050...* או *חסום תחנה* ושם התחנה.");
      }
      recordEvent("command", `נהג ${phone} חסם סדרן`);
      return true;
    }
    if ((mm = raw.match(/^חסום (?:את )?(?:ה)?סדרן\s+([+\d][\d\s-]{8,16})$/)) || (mm = raw.match(/^חסום\s+([+\d][\d\s-]{8,16})$/))) {
      const saved = driverApp.setDispatcherBlocked(phone, "phone", mm[1], true);
      const shown = formatIsraeliPhone(saved);
      await reply(`🚫 *חסמתי את הסדרן* ${shown}\nנסיעות ממנו לא יגיעו יותר, לא כאן ולא באפליקציה.\n\n${undoHint(shown.replace(/\D/g, ""))}`);
      return true;
    }
    if ((mm = raw.match(/^חסום (?:את )?(?:ה)?תחנה\s+(.+)$/s))) {
      const saved = driverApp.setDispatcherBlocked(phone, "station", mm[1], true);
      await reply(`🚫 *חסמתי את התחנה* ${saved}\nנסיעות שכתוב בהן "${saved}", או שנשלחות בשם הזה, לא יגיעו יותר.\n\n${undoHint(saved)}`);
      return true;
    }
    if ((mm = raw.match(/^(?:בטל|הסר) (?:את )?חסימ(?:ה|ת)(?: (?:ה)?(?:סדרן|תחנה))?\s+(.+)$/s))) {
      const value = mm[1].trim();
      const { phones, stations } = driverApp.dispatcherBlocksOf(phone);
      const asPhone = normalizeMobile(value);
      if (asPhone && phones.includes(asPhone)) {
        driverApp.setDispatcherBlocked(phone, "phone", asPhone, false);
        await reply(`✅ ביטלתי את החסימה של ${formatIsraeliPhone(asPhone)}. הנסיעות שלו יגיעו שוב.`);
        return true;
      }
      const station = stations.find((s) => sameStation(s, value));
      if (station) {
        driverApp.setDispatcherBlocked(phone, "station", station, false);
        await reply(`✅ ביטלתי את החסימה של התחנה ${station}. הנסיעות שלה יגיעו שוב.`);
        return true;
      }
      await reply(`לא מצאתי חסימה של "${value}".\n${blockedListText(phone)}`);
      return true;
    }
    if (norm === "חסומים" || norm === "סדרנים חסומים" || norm === "תחנות חסומות" || norm === "החסומים שלי") {
      await reply(blockedListText(phone));
      return true;
    }
    return false;
  } catch (err) {
    if (!err?.status) recordError("dispatcher_block", err);
    await reply(`⚠️ ${err?.message || "משהו השתבש. נסה שוב."}`);
    return true;
  }
}
async function handleVehicleFilter(sock, jid, rawPhone, norm) {
  const command = parseVehicleCommand(norm);
  if (!command) return false;
  const phone = cleanPhone(rawPhone);
  try {
    const hidden = command.show ? driverApp.hiddenVehiclesOf(phone) : driverApp.setHiddenVehicles(phone, command);
    if (!command.show) recordEvent("command", `נהג ${phone} שינה סוג רכב`);
    await sendCard(sock, jid, { text: vehicleStatusText(hidden, !command.show) });
  } catch (err) {
    await sendCard(sock, jid, { text: `⚠️ ${err.message || "לא הצלחתי לשמור"}` });
  }
  return true;
}

function vehicleStatusText(hidden, changed) {
  const lines = Object.entries(VEHICLE_LABELS).map(([key, label]) => `${hidden.includes(key) ? "🚫" : "✅"} ${label}`);
  return `🚐 *${changed ? "עודכן. " : ""}סוגי רכב שמגיעים אליך*\n\n${lines.join("\n")}\n\n` +
    "🚫 = נסיעות שמבקשות רכב כזה לא יגיעו, לא כאן ולא באפליקציה.\n\n" +
    "לשינוי כתוב:\n*רק רכב רגיל* · *בלי מיניק* · *בלי 8* · *בלי 12* · *בלי סטיישן*\n*עם מיניק* · *כל הרכבים*\n" +
    "באפליקציה: הגדרות > נסיעות וסינון > סוג רכב";
}

function blockedListText(phone) {
  const { phones, stations } = driverApp.dispatcherBlocksOf(phone);
  if (!phones.length && !stations.length) {
    return "🚫 אין לך סדרנים או תחנות חסומים.\nלחסימה: בתפריט של התראה על נסיעה > *🚫 חסום את הסדרן*, או *חסום סדרן 050...* / *חסום תחנה* ושם.";
  }
  return "🚫 *חסומים אצלך*\n\n" +
    [...phones.map((p) => `📞 ${formatIsraeliPhone(p)}`), ...stations.map((s) => `🏢 ${s}`)].join("\n") +
    "\n\nלביטול: *בטל חסימה* ואחריו המספר או השם.";
}

const LETTER = "([בגדהוזחטי])";
async function handleListTools(sock, jid, rawPhone, norm, m) {
  const phone = cleanPhone(rawPhone);
  const reply = (text) => sendCard(sock, jid, { text });
  const listLine = (no) => publisher.getLists(phone)[no - 1];
  const orderText = (no) => {
    const list = listLine(no);
    const blocked = new Set(driverApp.blockedGroupsOf(phone));
    if (!list.groups.length) return `📋 *${list.name}* ריקה. מוסיפים: *הוסף להפצה${no > 1 ? ` ${LIST_LETTERS_UI[no - 1]}` : ""} 1 2 3* (המספרים מ"הקבוצות שלי").`;
    return `📋 *סדר ההפצה: ${list.name}*\nהעליונה מקבלת ראשונה.\n\n` +
      list.groups.map((g, i) => `${i + 1}. ${g.name}${blocked.has(g.id) ? " 🚫" : ""}`).join("\n") +
      `\n\nלהזזה: *העבר ב${list.syncName} 5 ל 1*\nלרשימה אחרת: *העבר 5 מ${list.syncName} להפצה ב*`;
  };
  try {
    let mm;
    if ((mm = norm.match(new RegExp(`^סדר (?:ה)?הפצה(?: ${LETTER})?$`)))) {
      await reply(orderText(listNoForLetter(mm[1])));
      return true;
    }
    if ((mm = norm.match(new RegExp(`^העבר ב?הפצה(?: ${LETTER})? (\\d{1,2}) ל ?(\\d{1,2}|ראש|סוף)$`)))) {
      const no = listNoForLetter(mm[1]);
      const g = listLine(no).groups[Number(mm[2]) - 1];
      if (!g) throw new PublishError(404, "אין קבוצה במקום הזה");
      const to = mm[3] === "ראש" ? "first" : mm[3] === "סוף" ? "last" : Number(mm[3]);
      publisher.moveGroup(phone, no, g.id, to);
      await reply(`✅ הוזז.\n\n${orderText(no)}`);
      return true;
    }
    if ((mm = norm.match(new RegExp(`^העבר (\\d{1,2}) מ ?הפצה(?: ${LETTER})? ל ?הפצה(?: ${LETTER})?$`)))) {
      const from = listNoForLetter(mm[2]);
      const to = listNoForLetter(mm[3]);
      const g = listLine(from).groups[Number(mm[1]) - 1];
      if (!g) throw new PublishError(404, "אין קבוצה במקום הזה");
      publisher.transferGroup(phone, from, g.id, to);
      await reply(`✅ "${g.name}" עברה ל"${listLine(to).name}".`);
      return true;
    }
    if ((mm = norm.match(/^מהירות(?: הפצה)?(?: (רגיל|רגילה|מהיר|מהירה|טורבו))?$/))) {
      const ids = { "רגיל": "normal", "רגילה": "normal", "מהיר": "fast", "מהירה": "fast", "טורבו": "turbo" };
      if (mm[1]) publisher.setSettings(phone, { speed: ids[mm[1]] });
      const current = publisher.getSettings(phone).speed;
      await reply(`⚡ *מהירות הפצה: ${PUBLISH_SPEEDS[current].label}*\n${PUBLISH_SPEEDS[current].note}\n\n` +
        Object.values(PUBLISH_SPEEDS).map((s) => `• *מהירות הפצה ${s.label}*`).join("\n"));
      return true;
    }
    if (norm === "שינויים בהפצה" || norm === "היסטוריית הפצה" || norm === "שינויים") {
      const h = publisher.history(phone).slice(0, 10);
      await reply(h.length
        ? `🕓 *שינויים אחרונים ברשימות*\n\n${h.map((x, i) => `${i + 1}. ${x.undone ? "~" : ""}${x.text}${x.undone ? "~ (הוחזר)" : ""}`).join("\n")}\n\nלהחזרה: *החזר שינוי 1*`
        : "🕓 עוד אין שינויים ברשימות.");
      return true;
    }
    if ((mm = norm.match(/^החזר שינוי (\d{1,2})$/))) {
      const entry = publisher.history(phone)[Number(mm[1]) - 1];
      if (!entry) throw new PublishError(404, "אין שינוי במספר הזה");
      publisher.undo(phone, entry.id);
      await reply(`↩️ הוחזר: ${entry.text}`);
      return true;
    }
    if ((mm = norm.match(/^(חסום|פתח) קבוצה (\d{1,3})$/))) {
      const groups = await listDriverGroups(phone);
      if (!groups) throw new PublishError(409, "אי אפשר לקרוא את הקבוצות כרגע. ודא שהוואטסאפ מחובר.");
      const g = groups[Number(mm[2]) - 1];
      if (!g) throw new PublishError(404, "אין קבוצה במספר הזה. המספרים ב\"הקבוצות שלי\".");
      driverApp.setGroupBlocked(phone, g.id, mm[1] === "חסום");
      await reply(mm[1] === "חסום"
        ? `🚫 לא תקבל נסיעות מ"${g.name}". אם היא ברשימת הפצה, הפרסום אליה ממשיך.`
        : `✅ "${g.name}" פתוחה שוב לקבלת נסיעות.`);
      return true;
    }
    // קבוצות מועדפות: אותה נסיעה מכמה קבוצות מגיעה מהמועדפת. המספרים מ"הקבוצות שלי"
    if ((mm = norm.match(/^(הסר )?קבוצה מועדפת (\d{1,3})$/))) {
      const groups = await listDriverGroups(phone);
      if (!groups) throw new PublishError(409, "אי אפשר לקרוא את הקבוצות כרגע. ודא שהוואטסאפ מחובר.");
      const g = groups[Number(mm[2]) - 1];
      if (!g) throw new PublishError(404, "אין קבוצה במספר הזה. המספרים ב\"הקבוצות שלי\".");
      driverApp.setGroupPreferred(phone, g.id, !mm[1]);
      await reply(mm[1]
        ? `✅ "${g.name}" כבר לא מועדפת.`
        : `⭐ "${g.name}" מועדפת. כשאותה נסיעה מגיעה מכמה קבוצות, *ת* יישלח בקבוצה הזו.\nכל המועדפות: *קבוצות מועדפות*`);
      return true;
    }
    if (norm === "קבוצות מועדפות") {
      const ids = driverApp.preferredGroupsOf(phone);
      const groups = ids.length ? await listDriverGroups(phone) : [];
      const names = ids.map((id) => groups?.find((g) => g.id === id)?.name || groupMetadataCache.get(id)?.subject || "קבוצה");
      await reply(ids.length
        ? `⭐ *הקבוצות המועדפות שלך*\n\n${names.map((n, i) => `${i + 1}. ${n}`).join("\n")}\n\nכשאותה נסיעה מגיעה מכמה קבוצות, *ת* יישלח במועדפת.\nלהוספה: *קבוצה מועדפת 4* · להסרה: *הסר קבוצה מועדפת 4* (המספרים מ"הקבוצות שלי")`
        : "⭐ אין לך קבוצות מועדפות.\nכשאותה נסיעה מגיעה מכמה קבוצות, היא תגיע מהמועדפת.\nלהוספה: *קבוצה מועדפת 4* (המספר מ\"הקבוצות שלי\"), או באפליקציה: הגדרות > נסיעות וסינון > קבוצות.");
      return true;
    }
    // סדרנים מועדפים. "מועדף" בציטוט של התראה = הסדרן של הנסיעה
    if ((mm = norm.match(/^(הסר )?מועדף(?: ([0-9 ]{9,15}))?$/))) {
      let target = mm[2] ? mm[2].replace(/\s+/g, "") : "";
      let name = "";
      if (!target) {
        const quoted = m?.message?.extendedTextMessage?.contextInfo?.stanzaId;
        const info = quoted ? sentAlertsCache.get(quoted) : null;
        target = info?.senderPhone || "";
        name = info?.senderName || "";
        if (!target) throw new PublishError(400, "כתוב *מועדף* ומספר, או השב *מועדף* בציטוט של התראה על נסיעה.");
      }
      const list = driverApp.setFavorite(phone, target, !mm[1], name);
      await reply(mm[1] ? `✅ הוסר מהמועדפים. נשארו ${list.length}.` : `⭐ נוסף למועדפים. נסיעות ממנו יגיעו מסומנות ⭐.\nכל המועדפים: *מועדפים*`);
      return true;
    }
    if (norm === "מועדפים" || norm === "סדרנים מועדפים") {
      const list = driverApp.favoritesOf(phone);
      await reply(list.length
        ? `⭐ *הסדרנים המועדפים שלך*\n\n${list.map((f, i) => `${i + 1}. ${f.name ? `${f.name} · ` : ""}${formatIsraeliPhone(f.phone)}`).join("\n")}\n\nלהסרה: *הסר מועדף 050...*`
        : "⭐ אין לך עדיין סדרנים מועדפים.\nלהוספה: *מועדף 0501234567*, או השב *מועדף* בציטוט של התראה.");
      return true;
    }
    return false;
  } catch (err) {
    if (!(err instanceof PublishError) && !err?.status) recordError("list_tools", err);
    await reply(`⚠️ ${err?.message || "משהו השתבש. נסה שוב."}`);
    return true;
  }
}
const LIST_LETTERS_UI = ["", "ב", "ג", "ד", "ה", "ו", "ז", "ח", "ט", "י"];

// ==========================================
// חיבור הוואטסאפ מתוך האפליקציה: הקוד מוצג על המסך, ולכן לא תלוי בבוט הראשי.
// הפקת הקוד לוקחת עד חצי דקה, ולכן היא רצה ברקע והאפליקציה שואלת מה המצב
// ==========================================
const appLinks = new Map(); // phone -> { starting, error, times }
const APP_LINKS_PER_HOUR = 6;
const appLinkOf = (phone) => {
  if (!appLinks.has(phone)) appLinks.set(phone, { starting: false, error: "", times: [] });
  return appLinks.get(phone);
};

function appLinkStatus(phone) {
  const link = appLinkOf(phone);
  const state = getDriverLinkState(phone);
  if (state === "connected" || state === "reconnecting") return { state };
  if (link.starting) return { state: "starting" };
  const code = getActivePairingCode(phone);
  if (code) return { state, code };
  const session = getDriverSession(phone);
  const expired = link.times.length && session?.status === "qr_expired";
  return {
    state,
    error: link.error || (expired
      ? session.pairingEntered
        ? "הקוד הוזן, אבל וואטסאפ לא השלים את החיבור. קח קוד חדש והזן אותו מיד."
        : "הקוד פג לפני שהוזן. קח קוד חדש."
      : ""),
  };
}

function startAppLink(phone, { fresh = false } = {}) {
  const link = appLinkOf(phone);
  const now = appLinkStatus(phone);
  // חיבור קיים לא נוגעים בו, וקוד חי לא מוחלף אלא אם הנהג ביקש
  if (["connected", "reconnecting", "starting"].includes(now.state) || (now.code && !fresh)) return now;
  link.times = link.times.filter((t) => Date.now() - t < 60 * 60 * 1000);
  if (link.times.length >= APP_LINKS_PER_HOUR) {
    link.error = "ביקשת הרבה קודים. וואטסאפ עלול לחסום, ולכן צריך לחכות שעה.";
    return appLinkStatus(phone);
  }
  link.times.push(Date.now());
  link.error = "";
  link.starting = true;
  requestDriverPairingCode(phone, {
    onRideMessage: handleIncomingMessage,
    onReaction: handleReaction,
    onStatusChange: handleDriverStatusChange,
    onEvent: recordEvent,
  })
    .then(() => recordEvent("system", `נהג ${phone} ביקש קוד חיבור מהאפליקציה`))
    .catch((err) => {
      // קוד שהופק לפני פחות מדקה עדיין תקף ומוצג, ולכן זו לא שגיאה
      if (err?.code === "PAIRING_COOLDOWN") {
        const min = Math.ceil((err.waitSec || 60) / 60);
        link.error = err.activeCode ? "" : `צריך לחכות ${min === 1 ? "דקה" : `${min} דקות`} לפני קוד נוסף, כדי שוואטסאפ לא יחסום.`;
      } else link.error = err?.message || "לא הצלחתי להפיק קוד. נסה שוב.";
    })
    .finally(() => { link.starting = false; });
  return { state: "starting" };
}

// הבוט הראשי מנותק חצי שעה: נהג מקושר שעוד אין לו אפליקציה מקבל קישור אליה, פעם אחת לכל ניתוק.
// דרך בוט הטלגרם אם הוא מחובר אליו, וגם לצ'אט שלו עם עצמו. לא בשבת ובחג ולא בלילה
export async function offerAppWhileBotDown(now = new Date()) {
  if (getMainBotStatus().connected) return 0;
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", hourCycle: "h23" }).format(now));
  if (isShabbatOrYomTov(now) || hour < 6) {
    setTimeout(() => offerAppWhileBotDown().catch(() => {}), 30 * 60 * 1000).unref?.();
    return 0;
  }
  const text = "🚖 הבוט בוואטסאפ לא זמין כרגע, אבל אפשר להמשיך לעבוד מהאפליקציה: להפעיל חיפוש, לקבל נסיעות ולשלוח ת.\n\n" +
    `להורדה (אנדרואיד):\n${APP_DOWNLOAD_URL}\n\nנכנסים עם מספר הטלפון שלך. קוד הכניסה יגיע בוואטסאפ, לצ'אט שלך עם עצמך.`;
  let count = 0;
  for (const { phone } of getHealthConnections().drivers.filter((d) => d.connected)) {
    if (!isUserApproved(phone) || isUserAdmin(phone) || driverApp.usesApp(phone)) continue;
    const viaTelegram = await sendTextViaBot(phone, text);
    const viaSelf = await ownDriverSock(phone)?.sendMessage(`${phone}@s.whatsapp.net`, { text }).then(() => true, () => false);
    if (viaTelegram || viaSelf) count++;
  }
  if (count) recordEvent("system", `הבוט מנותק: ${count} נהגים בלי אפליקציה קיבלו קישור להורדה`);
  return count;
}

// אפליקציית הנהגים: הבוט הראשי שולח את קוד הכניסה
const driverApp = createDriverApp({
  billing,
  support,
  onAppRequest: (phone, version) => usage.app(phone, version),
  latestApp,
  suggestUpdate: suggestAppUpdate,
  // "שילמתי" באפליקציה: המנהל מקבל מיד, והנהג מתבקש בוואטסאפ לשלוח צילום מסך
  notifyPaid: async (phone, claim) => {
    const ok = await notifyAdminOfClaim(claim);
    if (ok) await sendToDriver(phone, { text: "📸 קיבלנו שלחצת \"שילמתי\". שלחו לכאן *צילום מסך* של התשלום, ונאשר בהקדם." }).catch(() => null);
    return ok;
  },
  dir: path.join(__dirname, "driver-app-data"),
  isApproved: (phone) => phone !== cleanPhone(loadUsersData().botPhone) && isUserApproved(phone),
  getProfile: (phone) => {
    const data = loadUsersData();
    const user = (data.approvedUsers || []).find((u) => cleanPhone(u.phone) === phone);
    return { name: user?.name || "נהג", whatsappLinked: isDriverSessionConnected(phone), whatsappState: getDriverLinkState(phone) };
  },
  isMainBotOnline: () => Boolean(getMainBotSock() && getMainBotStatus().connected),
  whatsapp: { status: appLinkStatus, start: startAppLink },
  // גם בלי הבוט הראשי אפשר להיכנס: הקוד נשלח מהוואטסאפ של הנהג עצמו.
  // לא בודקים כאן את המספר המבוקש, כדי שהתשובה לא תגלה מי רשום
  isBotOnline: () => Boolean(getMainBotSock() && getMainBotStatus().connected) || getHealthConnections().drivers.some((d) => d.connected),
  // הסדרן אישר ("ק" או מספר של לקוח): גם הודעה בבוט, לא רק באפליקציה
  onApproved: async (phone, ride) => {
    const route = ride.spoken || (ride.from ? `${ride.from} ← ${ride.to}` : "");
    const card = ui.dispatcherApprovedCard({ route, dispatcher: ride.dispatcher, contact: ride.contact, by: ride.by });
    // הסדרן אישר = לקחת את הנסיעה: מיד שואלים כמה תותים להוריד
    await sendToDriver(phone, ui.withFeeQuestion(card, ride.alertId ? driverApp.feeInfoByAlert(phone, ride.alertId) : null));
  },
  // ישירות למספר שהוקלד, בלי מיפוי LID שעלול להפנות למישהו אחר
  sendCode: async (phone, code) => {
    const viaMain = Boolean(getMainBotSock() && getMainBotStatus().connected);
    const sock = viaMain ? getMainBotSock() : ownDriverSock(phone);
    if (!sock) throw new Error("קוד הכניסה לא נשלח: הבוט הראשי מנותק, והוואטסאפ של הנהג לא מקושר");
    const jid = `${phone}@s.whatsapp.net`;
    try {
      await sendCard(sock, jid, ui.appLoginCodeCard(code), viaMain ? {} : { variant: "off" });
    } catch (e) {
      console.log(`⚠️ [אפליקציה] הודעת ההסבר לקוד הכניסה נכשלה: ${e?.message}`);
    }
    // הקוד תמיד לבד ואחרון: להעתקה בלחיצה ארוכה, וגם כשכפתור ההעתקה לא מוצג במכשיר
    await sock.sendMessage(jid, { text: code });
  },
  telegram: {
    status: (phone) => getTelegramStatus(phone),
    request: (phone, telegramPhone) => requestTelegramCode(phone, telegramPhone),
    verify: (phone, code, password) => verifyTelegramCode(phone, code || null, password).then((r) => telegramLinkedNotice(phone, r)),
    disconnect: (phone) => disconnectTelegram(phone),
    botLink: (phone) => getBotLinkStatus(phone),
    // צ'אט עם בוט של תחנה באפליקציה: רק מה שהנהג שולח או לוחץ
    botSend: (phone, bot, text) => sendTelegramBotText(phone, bot, text),
    botPress: (phone, bot, msgId, row, col) => pressTelegramBotButton(phone, bot, msgId, row, col),
    botRead: (phone, bot) => markTelegramBotRead(phone, bot),
    // שיחה עם בוט של תחנה (אחרי "ת" על נסיעה עם קישור טלגרם) נכנסת לצ'אטים באפליקציה
    attachBotChat: (handlers) => setTelegramSystemCallbacks(handlers),
  },
  // מדריך הטלגרם עם הקישור האישי לבוט, ישירות למספר של הנהג
  sendTelegramGuide: async (phone) => {
    const sock = getMainBotSock();
    const jid = `${phone}@s.whatsapp.net`;
    if (sock && getMainBotStatus().connected) {
      await sendDriverScreen(sock, jid, phone, "telegram");
      return true;
    }
    const own = ownDriverSock(phone);
    if (!own) return false;
    await sendCard(own, jid, DRIVER_SCREENS.telegram(getScreenContext(phone)), { variant: "off" });
    return true;
  },
  // דיווח מהאפליקציה: לקבוצת התיקונים, ואם לא הצליח, למנהל
  sendReport: async (phone, text) => {
    if (await sendBugReportToGroup(null, text)) {
      recordEvent("system", `דיווח מהאפליקציה מהנהג ${phone} נשלח לקבוצת התיקונים`);
      return true;
    }
    const sock = getMainBotSock();
    if (!sock || !getMainBotStatus().connected) return false;
    const admin = cleanPhone(loadUsersData().adminPhone || "972515157166");
    await sock.sendMessage(`${admin}@s.whatsapp.net`, { text });
    recordEvent("system", `דיווח מהאפליקציה מהנהג ${phone} נשלח למנהל`);
    return true;
  },
  describeSearch: (s) => describeMode(s),
  describeRide: (data) => {
    const text = data.cleanedText || data.rawText || "";
    const route = parseRideRoute(text, data.senderPhone);
    const requestPhone = extractRequestPhone(data.rawText || text);
    const contact = [requestPhone, route.dispatcherPhone, data.senderPhone].map(normalizeMobile).find(Boolean);
    return {
      text,
      ...describeRoute(text, { group: data.groupName || "" }),
      // תפיסה דרך קישור (בוט של תחנה): באפליקציה כפתור "ת" אחד, בלי "לפרטי"
      ...claimByLinkOf(data, text),
      group: data.groupName || "",
      source: data.isTelegram ? "telegram" : "whatsapp",
      // מזהה הקבוצה לחלון ההודעות האחרונות: וואטסאפ (@g.us) או טלגרם (tg:...)
      groupJid: String(data.groupJid || "").endsWith("@g.us") ? data.groupJid : data.isTelegram ? telegramGroupKey(data.telegramChatId) : null,
      dispatcher: data.senderName || "",
      contact: contact || null,
      // "לבקש במספר הזה בלבד" / "לבקש פה 05...": תופסים רק במספר הזה. באפליקציה רק "ת", בלי "לפרטי" ובלי קבוצה
      ...(() => {
        const raw = data.rawText || text;
        const groupOnly = noPrivateRequest(raw, data.senderName || "");
        return { requestOnly: !groupOnly && (Boolean(requestPhone) || privateRequestOnly(raw, data.senderName || "")), groupOnly };
      })(),
      chatJid: data.senderJid && !String(data.senderJid).endsWith("@g.us") ? data.senderJid : null,
      contactIsSender: Boolean(contact) && contact === normalizeMobile(data.senderPhone),
      // למעקב באתר: איזה חיפוש תפס את הנסיעה ולמה
      matchSearch: String(data.searchDesc || "").slice(0, 120),
      matchReason: String(data.matchedReason || "").slice(0, 200),
    };
  },
  claimRide: (phone, alertId, options) => {
    const info = sentAlertsCache.get(alertId);
    if (!info || cleanPhone(info.driverPhone) !== phone) return { success: false, message: "הנסיעה כבר לא זמינה לבקשה" };
    return claimRideFromWeb(alertId, phone, options?.claimText || "תן", options);
  },
  chatsDir: path.join(__dirname, "driver-app-chats"),
  getSession: getDriverSession,
  getBotPhone: () => cleanPhone(loadUsersData().botPhone || getMainBotStatus().phone),
  // כרטיס של הבוט: הטקסט והכפתורים, כדי שבאפליקציה אפשר ללחוץ עליהם כמו בוואטסאפ
  getSentText: (id) => {
    const sent = recentInteractive.get(id);
    if (!sent) return null;
    const buttons = waButtons(sent.nativeButtons);
    return buttons && sent.body ? { text: sent.body, buttons } : sent.text || null;
  },
  listGroups: listDriverGroups,
  getPublisher: () => publisher,
  // הקבוצות והערוצים של הנהג בטלגרם, לסינון. רק שמות ומזהים, בלי הודעות. null = טלגרם לא מחובר
  listTelegramGroups: async (phone) => {
    if (!getTelegramStatus(phone).connected) return null;
    let timer;
    try {
      const dialogs = await Promise.race([
        getTelegramDialogs(phone),
        new Promise((resolve) => { timer = setTimeout(() => resolve(null), 12000); }),
      ]);
      if (!dialogs) return null;
      const seen = new Set();
      return dialogs
        .filter((d) => (d.isGroup || d.isChannel) && !isBotAlertGroupTitle(d.title) && telegramGroupKey(d.id))
        .map((d) => ({ id: telegramGroupKey(d.id), name: d.title || "ללא שם", size: 0, channel: Boolean(d.isChannel && !d.isGroup) }))
        .filter((g) => !seen.has(g.id) && seen.add(g.id))
        .sort((a, b) => a.name.localeCompare(b.name, "he", { numeric: true }));
    } catch (err) {
      recordError("driver_app_telegram_groups", err);
      return null;
    } finally {
      clearTimeout(timer);
    }
  },
  quoteForRide: (phone, ride) => {
    const info = ride.alertId ? sentAlertsCache.get(ride.alertId) : null;
    return info && cleanPhone(info.driverPhone) === phone ? buildQuotedRideMessage(info) : null;
  },
  getSearch: () => dashboardRuntime.driverSearch,
  onError: (err) => recordError("driver_app", err),
});

// הפעלת לוח הבקרה ו-API ישירות בתוך הבוט
const dashboardRuntime = {
  // חשבון הדגמה לבודקים של גוגל פליי, כבוי בלי DEMO_LOGIN_CODE ב-.env. מופרד לגמרי מהנהגים
  driverApp: withDemoAccount(driverApp, { dir: path.join(__dirname, "driver-app-demo-data"), describeSearch: describeMode, onError: (err) => recordError("driver_app_demo", err) }),
  // מעקב שימוש אמיתי ופניות של נהגים, למסכים באתר
  usage,
  support,
  // מסך המנויים באתר
  billing,
  billablePhones,
  driverName,
  sendBillingToDriver,
  getUserSearch,
  setUserSearch,
  stopUserSearch,
  getAllUserSearches,
  processDriverCommand,
  describeMode,
  normalizeText,
  notifySearchChangedFromSite,
  isRegistered: () => Boolean(getMainBotStatus().registered),
  groupCount: () => groupMetadataCache.size,
  dedupeSize: () => deduper.size,
  getAllSessions: () => getAllSessionsSummary(),
  getConnectionHealth: () => getConnectionHealth(),
  getLiveRides: (phone) => getLiveRides(phone),
  // 50 הנסיעות האחרונות שהגיעו לנהג מהחיפוש, למעקב באתר
  driverRecentRides: (phone, limit) => driverApp.recentRides(phone, limit),
  // כרטיס נהג באתר
  driverConnHistory: (phone) => getDriverConnHistory(phone),
  driverStorage: (phone) => getDriverStorage(phone),
  driverGroups: (phone) => cachedDriverGroups(phone),
  driverSettings: (phone) => ({
    dedupeMinutes: driverApp.dedupeMinutesOf(phone) || DEDUPE_MINUTES,
    blockedGroups: driverApp.blockedGroupsOf(phone).length,
    preferredGroups: (driverApp.preferredGroupsOf(phone) || []).length,
  }),
  claimRideFromWeb: (rideId, phone, claimText) => claimRideFromWeb(rideId, phone, claimText),
  simulateLiveRide: (sim) => simulateLiveRide(sim),
  getDriverLocation: (phone) => getDriverLocation(phone),
  setDriverLocation: (phone, loc) => setDriverLocation(phone, loc),
  notifyOwner: async (text) => {
    const sock = getMainBotSock();
    if (!sock) return;
    try {
      const adminPhone = loadUsersData().adminPhone;
      if (adminPhone) {
        await sock.sendMessage(`${cleanPhone(adminPhone)}@s.whatsapp.net`, { text });
      }
    } catch (e) {}
  },
  sendApprovalAndOnboarding: (phone, name) => sendApprovalAndOnboarding(phone, name),
  requestPairingCodeForPhone: async (phone, isBot = false, options = {}) => {
    if (isBot) {
      return await requestMainBotPairingCode(
        phone,
        {
          onMessage: handleIncomingMessage,
          onReaction: handleReaction,
          onStatusChange: handleMainBotStatusChange,
          onEvent: recordEvent,
        },
        options
      );
    }
    const hadCode = Boolean(getActivePairingCode(phone));
    const code = await requestDriverPairingCode(
      phone,
      {
        onRideMessage: handleIncomingMessage,
        onReaction: handleReaction,
        onStatusChange: handleDriverStatusChange,
        onEvent: recordEvent,
      },
      options
    );
    // קוד שהופק מהאתר מגיע גם לנהג בוואטסאפ, עם כפתור העתקה, כדי שיוכל להדביק באותו טלפון
    const mainSock = getMainBotSock();
    if (code && mainSock && getMainBotStatus().connected) {
      const jid = getDestinationJid(cleanPhone(phone));
      if (!options.reused) schedulePairingReminder(mainSock, jid, phone);
      sendPairingCodeMessages(mainSock, jid, code, { phone: cleanPhone(phone), replaced: hadCode && !options.reused })
        .catch((e) => console.log(`⚠️ קוד החיבור מהאתר לא נשלח לנהג בוואטסאפ: ${e?.message}`));
    }
    return code;
  },
  disconnectDriver: (phone) => {
    return disconnectDriverSession(phone);
  },
  resetDriverAuth: (phone) => {
    resetUserCooldown(phone);
    return resetDriverAuth(phone);
  },
  resetMainBotAuth: async () => {
    return await resetMainBotAuth({
      onMessage: handleIncomingMessage,
      onReaction: handleReaction,
      onStatusChange: handleMainBotStatusChange,
      onEvent: recordEvent,
    });
  },
  purgeAllDriverSessions: () => {
    return purgeAllDriverSessions();
  },
  startMainBotQr: async () => {
    return await startMainBotQr({
      onMessage: handleIncomingMessage,
      onReaction: handleReaction,
      onStatusChange: handleMainBotStatusChange,
      onEvent: recordEvent,
    });
  },
  cancelPairing: (phone, isBot = false) => {
    return isBot ? cancelMainBotPairing() : cancelDriverPairing(phone);
  },
  ensureDriverSessionForQr: async (phone, options = {}) => {
    return await ensureDriverSessionForQr(phone, {
      onRideMessage: handleIncomingMessage,
      onReaction: handleReaction,
      onStatusChange: handleDriverStatusChange,
      onEvent: recordEvent,
    }, options);
  },
  // הודעת תפוצה מהאתר: טקסט, וגם תמונות / סרטונים / קבצים (נשלחים כתמונה וכסרטון, לא כקובץ).
  // targetType: all | connected | selected (רק הנהגים ב-options.phones)
  // סטטוסים שהבוט העלה, עם מספר הצפיות ומי צפה
  statusPosts: () => {
    const users = loadUsersData();
    const names = new Map([...(users.approvedUsers || []), ...(users.pendingUsers || [])].map((u) => [cleanPhone(u.phone), u.name || ""]));
    return {
      posts: statusTracker.list((jid) => {
        const phone = cleanPhone(jid);
        return /^\d{9,13}$/.test(phone) ? { phone, name: names.get(phone) || "" } : null;
      }),
      contacts: statusTracker.contacts().length,
      sync: statusTracker.syncInfo(),
    };
  },
  syncBotContacts: () => syncBotContacts(getMainBotSock(), { manual: true }),
  deleteStatus: (id) => deleteStatus(id),
  broadcastToDrivers: async (message, targetType = "all", options = {}) => {
    const mainSock = getMainBotSock();
    if (!mainSock || !getMainBotStatus().connected) {
      throw new Error("הבוט הראשי אינו מחובר כרגע לוואטסאפ");
    }

    const cleanMsg = String(message || "").trim();
    const media = Array.isArray(options.media) ? options.media : [];
    if (!cleanMsg && !media.length) {
      throw new Error("תוכן ההודעה ריק");
    }

    const usersNow = loadUsersData();
    const approved = usersNow.approvedUsers || [];
    // סטטוס: כמו בטלפון - מוצג לכל אנשי הקשר של הבוט (וגם לבוט עצמו, כדי שיופיע בוואטסאפ שלו). אין בחירת נהגים
    if (options.asStatus) {
      const { audience, botPhone } = statusAudience();
      const what = media.length ? `${media.length} קבצים${cleanMsg ? " וטקסט" : ""}` : "טקסט";
      const status = await runStatus({
        sock: mainSock,
        audience,
        selfJid: botPhone ? `${botPhone}@s.whatsapp.net` : null,
        message: cleanMsg,
        media,
        color: options.color,
        onProgress: options.onProgress,
      });
      for (const p of status.posts) statusTracker.addPost({ ...p, audience: audience.length });
      recordEvent("broadcast", `סטטוס (${what}) הועלה ומוצג ל-${audience.length} אנשי קשר`);
      return { success: true, ...status };
    }
    let targets;
    if (targetType === "selected") {
      const wanted = new Set((options.phones || []).map(cleanPhone).filter(Boolean));
      targets = approved.filter((u) => wanted.has(cleanPhone(u.phone)));
    } else if (targetType === "connected") {
      const sessionsSummary = getAllSessionsSummary();
      const driverList = Array.isArray(sessionsSummary?.drivers) ? sessionsSummary.drivers : [];
      const connectedPhones = new Set(
        driverList.filter((s) => s.status === "connected" && !s.isMainBot).map((s) => cleanPhone(s.phone))
      );
      targets = approved.filter((u) => connectedPhones.has(cleanPhone(u.phone)) || isDriverSessionConnected(u.phone));
    } else {
      targets = approved;
    }
    // כל נהג פעם אחת, רק עם מספר תקין
    const seen = new Set();
    targets = targets
      .map((u) => ({ phone: cleanPhone(u.phone), name: u.name }))
      .filter((u) => u.phone && !seen.has(u.phone) && seen.add(u.phone));

    if (targets.length === 0) {
      return { success: true, total: 0, sentCount: 0, failedCount: 0, recipients: [] };
    }

    const what = media.length ? `${media.length} קבצים${cleanMsg ? " וטקסט" : ""}` : "טקסט";
    const result = await runBroadcast({
      sock: mainSock,
      targets,
      message: cleanMsg,
      media,
      jidOf: getDestinationJid,
      delayMs: media.length ? 1200 : 600,
      onProgress: options.onProgress,
      onSent: (driver) => recordEvent("broadcast", `הודעת תפוצה (${what}) נשלחה לנהג: ${driver.name || driver.phone}`),
    });
    for (const r of result.recipients) {
      if (r.status === "failed") console.error(`שגיאה בשליחת הודעת תפוצה ל-${r.phone}:`, r.error);
    }
    return { success: true, ...result };
  },
  requestTelegramCode: (phone) => requestTelegramCode(phone),
  verifyTelegramCode: (phone, code, password) => verifyTelegramCode(phone, code, password).then((r) => telegramLinkedNotice(phone, r)),
  disconnectTelegram: (phone) => disconnectTelegram(phone),
  getTelegramStatus: (phone) => getTelegramStatus(phone),
  getAllTelegramStatuses: () => getAllTelegramStatuses(),
  getTelegramDialogs: (phone) => getTelegramDialogs(phone),
  getTelegramBotLink: (phone) => getBotLinkStatus(phone),
  getTelegramBotInfo: () => getTelegramBotInfo(),
};
// ניטור עומס השרת וחיבורים: הודעה לקבוצת התיקונים רק כשמשהו חריג באמת (לא יותר מפעם ב-6 שעות לכל סוג)
const health = createHealthMonitor({
  // דרך הבוט הראשי, ואם הוא מנותק - דרך חשבון של נהג מחובר (אחרת התראה על ניתוק הבוט הראשי לא הייתה מגיעה)
  send: (text) => sendBugReportToGroup(null, text),
  stateFile: path.join(__dirname, "driver-app-data", "health-state.json"),
  getConnections: () => getHealthConnections(),
  onAbnormal: (kind, text) => {
    if (kind === "load") recordError("server_overload", new Error("השרת עמוס בצורה חריגה 10 דקות ברציפות"), { report: text.replace(/\*/g, "") });
    if (kind === "down:main") offerAppWhileBotDown().catch((err) => recordError("offer_app", err));
    // הניתוק של הבוט הראשי מופיע גם ביומן הבאגים באתר
    if (kind === "down:main") recordError("main_bot_down", new Error("הבוט הראשי מנותק מוואטסאפ חצי שעה או יותר"), { report: text.replace(/\*/g, "") });
  },
});
dashboardRuntime.health = health;
startDashboard(dashboardRuntime);
// דקה אחרי העלייה (כדי שהחיבורים יספיקו לעלות), דגימה כל 30 שניות
setTimeout(() => health.start(30000), 60 * 1000).unref?.();

// בדיקת מסירה: האם המכשיר המקושר של כל נהג עדיין ברשימת המכשירים שלו בוואטסאפ.
// מכשיר שנפל מהרשימה ממשיך לקבל קבוצות, אבל הודעות פרטיות לנהג כבר לא נשלחות אליו (לא מגיעות לאפליקציה).
// רץ 3 דקות אחרי עלייה וכל 6 שעות; תוצאה חריגה נרשמת בלוג וביומן הבאגים
async function checkDriverDeviceDelivery() {
  const mainSock = getMainBotSock();
  if (!mainSock?.getUSyncDevices || !getMainBotStatus().connected) return [];
  const out = [];
  for (const d of getHealthConnections().drivers) {
    if (!d.connected) continue;
    const sock = getDriverSession(d.phone)?.sock;
    const myDevice = Number(String(sock?.user?.id || "").split("@")[0].split(":")[1] || 0);
    try {
      const list = await mainSock.getUSyncDevices([`${d.phone}@s.whatsapp.net`], false, false);
      const devices = (list || []).map((x) => Number(x.device || 0));
      const ok = !myDevice || devices.includes(myDevice);
      out.push({ phone: d.phone, myDevice, devices, ok });
      console.log(`📨 [בדיקת מסירה ${d.phone}] המכשיר של הבוט: ${myDevice} | המכשירים בוואטסאפ: ${devices.join(",") || "-"} | ${ok ? "תקין" : "❌ המכשיר של הבוט לא ברשימה - הודעות פרטיות לא יגיעו אליו"}`);
      if (!ok) recordError("driver_device_missing", new Error(`נהג ${d.phone}: המכשיר המקושר של הבוט לא ברשימת המכשירים בוואטסאפ - הודעות פרטיות לא מגיעות לאפליקציה`), { phone: d.phone, myDevice, devices });
    } catch (err) {
      console.log(`📨 [בדיקת מסירה ${d.phone}] נכשלה: ${err.message}`);
    }
  }
  return out;
}
setTimeout(() => checkDriverDeviceDelivery().catch(() => {}), 3 * 60 * 1000).unref?.();
setInterval(() => checkDriverDeviceDelivery().catch(() => {}), 6 * 60 * 60 * 1000).unref?.();

// עדכון שגרם לקריסה והשרת חזר לבד לגרסה הקודמת (auto-sync.sh): רושמים ביומן הבאגים ומדווחים לקבוצת התיקונים
setTimeout(async () => {
  const file = "/tmp/wa-rollback.json";
  try {
    if (!fs.existsSync(file)) return;
    const info = JSON.parse(fs.readFileSync(file, "utf8"));
    fs.renameSync(file, file + ".reported");
    if (Date.now() - (info.at || 0) > 6 * 60 * 60 * 1000) return;
    const err = new Error(`עדכון ${String(info.bad).slice(0, 7)} גרם לקריסה - השרת חזר אוטומטית לגרסה ${String(info.good).slice(0, 7)}`);
    err.stack = String(info.log || "");
    recordError("auto_rollback", err, { badCommit: info.bad, goodCommit: info.good, statusAfterUpdate: info.status });
    await sendBugReportToGroup(
      null,
      `↩️ *עדכון גרם לקריסה - השרת חזר לבד לגרסה הקודמת*

עדכון פגום: ${String(info.bad).slice(0, 7)}
גרסה פעילה עכשיו: ${String(info.good).slice(0, 7)}

הבוט עובד כרגיל. העדכון הפגום לא ינוסה שוב עד שיעלה תיקון.
כל הפרטים (כולל שגיאת הקריסה) ביומן הבאגים באתר.`
    );
  } catch (e) {
    console.error("דיווח על חזרה לגרסה קודמת נכשל:", e.message);
  }
}, 90 * 1000).unref?.();

function connectTelegramManager() {
  setTelegramSystemCallbacks({
    getUserSearch,
    matchesAnySearch,
    filterRide: driverApp.filterRide,
    // חלון הקבוצה באפליקציה: גם הודעות מקבוצות טלגרם
    groupMessage: driverApp.groupMessage,
    deliverRideAlert,
    cleanSpamFromRide,
    detectNonRide,
    deduper,
    canMergeSource,
    mergeSource,
    alertDelivered,
    recordEvent,
    recordError,
    loadUsersData,
    saveUsersData,
    extractPhoneFromText,
    formatIsraeliPhone,
  });
}

// הפעלת הבוט הראשי ושחזור סשנים שמורים של נהגים
async function boot() {
  let botVersion = "?";
  try { botVersion = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "package.json"), "utf8")).version; } catch (e) {}
  console.log(`🚀 גרסה ${botVersion} - מאתחל מערכת ריבוי וואטסאפ (Multi-Session Baileys) וטלגרם (MTProto)...`);

  // (הוסר: סריקה סינכרונית של כל קובצי המפתחות בעלייה - עם מאות אלפי קבצים היא תקעה את הדיסק
  //  ואת העלייה לדקות, והבוט נראה "מנותק" אחרי כל הפעלה מחדש)

  // 0. הגדרת חיבורי מערכת עבור מנהל הטלגרם
  connectTelegramManager();

  // שומר חיבורים מופעל ראשון: גם אם שלב כלשהו בעלייה נתקע, תוך דקה-שתיים הוא מחבר כל חשבון מקושר
  startConnectionWatchdog();

  // 1+2. הבוט הראשי והנהגים עולים במקביל - נהג לא ממתין לבוט ולהפך
  const bootT0 = Date.now();
  await Promise.all([
    startMainBot({
      onMessage: handleIncomingMessage,
      onReaction: handleReaction,
      onStatusChange: handleMainBotStatusChange,
      onEvent: recordEvent,
    })
      .then(() => console.log(`⏱️ [עלייה] הבוט הראשי הופעל אחרי ${Date.now() - bootT0}ms`))
      .catch((e) => console.error("שגיאה בהפעלת הבוט הראשי (שומר החיבורים ינסה שוב):", e.message)),
    initSavedDriverSessions({
      onRideMessage: handleIncomingMessage,
      onReaction: handleReaction,
      onStatusChange: handleDriverStatusChange,
      onEvent: recordEvent,
    })
      .then(() => console.log(`⏱️ [עלייה] חיבורי הנהגים נטענו אחרי ${Date.now() - bootT0}ms`))
      .catch((e) => console.error("שגיאה בשחזור נהגים (שומר החיבורים ינסה שוב):", e.message)),
  ]);

  // 3. בוט הטלגרם הראשי (שליחת נסיעות לנהגים בפרטי) - לא תלוי בשום חיבור אחר
  startTelegramBot({ cleanPhone, isUserApproved, getUserSearch, recordEvent, formatIsraeliPhone })
    .catch((e) => console.error("שגיאה בהפעלת בוט הטלגרם:", e.message));

  // 4. שחזור חשבונות טלגרם של נהגים ברקע (חשבון אחד איטי לא עוצר את שאר המערכת)
  initSavedTelegramSessions().catch((e) => console.error("שגיאה בשחזור סשני טלגרם:", e.message));

  // סיכום מצב אחרי העלייה - שורה אחת ברורה בלוג
  setTimeout(() => {
    try {
      const sum = getAllSessionsSummary();
      const drv = (sum.drivers || []).map((d) => `${d.phone}:${d.status}`).join(", ") || "אין";
      console.log(`📊 מצב אחרי עלייה: בוט ראשי=${sum.bot?.state || (sum.bot?.connected ? "connected" : "?")} | נהגים: ${drv}`);
    } catch (e) {}
  }, 45000);
}

// העלייה תמיד רצה. (בעבר נבדק process.argv[1] - תחת pm2 הוא לפעמים הקובץ הפנימי של pm2,
// ואז השרת עלה בלי לחבר את הבוט והנהגים כלל.) כיבוי מכוון רק עם WA_NO_BOOT=1.
if (process.env.WA_NO_BOOT === "1") {
  console.log("⏸️ WA_NO_BOOT=1 - השרת עלה בלי חיבורי וואטסאפ/טלגרם");
} else {
  boot().catch((err) => {
    console.error("שגיאה בהפעלת הבוט:", err);
  });
}

// כיבוי מסודר בעת pm2 restart / עדכון מגיטהאב: סוגר סוקטים ונותן לקובצי האימות להישמר לפני יציאה
let shuttingDown = false;
async function handleGracefulShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`🛑 התקבל אות ${signal} - סוגר סוקטים של וואטסאפ בצורה מסודרת טרם יציאה...`);
  try {
    driverApp.shutdown();
  } catch (e) {
    console.error("שמירת נתוני האפליקציה נכשלה:", e.message);
  }
  try {
    publisher.shutdown();
  } catch (e) {
    console.error("שמירת ההפצות נכשלה:", e.message);
  }
  try {
    rideCounter.flush();
  } catch (e) {}
  try {
    await shutdownAllSockets();
  } catch (e) {}
  process.exit(0);
}
process.on("SIGINT", () => handleGracefulShutdown("SIGINT"));
process.on("SIGTERM", () => handleGracefulShutdown("SIGTERM"));

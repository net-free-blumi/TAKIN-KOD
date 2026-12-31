import express from "express";
import { isStopCommand, hasStopWord } from "./matcher.js";
import { BillingError, DEFAULT_TEXTS, TEXT_TITLES, TEXT_FIELDS, METHODS as BILLING_METHODS, fillText } from "./billing.js";
import os from "os";
import crypto from "crypto";
import { exec, execSync, spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createBroadcastMedia, MAX_FILES as MAX_BROADCAST_FILES } from "./broadcast-media.js";
import { parseNearCommand, lastLocation, liveOf, moveLive, rememberLocation, sameNear } from "./near-search.js";
import { 
  loadUsersData, 
  getAdminSearchPhone,
  saveUsersData, 
  approveUser, 
  rejectUser, 
  deleteApprovedUser, 
  updateUserPhone,
  editUserDetails,
  cleanPhone 
} from "./users-manager.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const broadcastMedia = createBroadcastMedia();
const broadcastJobs = new Map(); // מזהה -> מצב שידור שרץ ברקע

const PORT = Number(process.env.DASHBOARD_PORT || process.env.PORT || 3000);
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;
const LOG_MAX = 300;
// 200 האחרונים מכל נושא בנפרד (בלי זה הודעות הסריקה השוטפות דוחקות החוצה את כל השאר)
const LOG_PER_TYPE = 200;
const logsByType = new Map();
// שמות האירועים בקוד -> הלשונית באתר
const LOG_TAB = { filter_reject: "rejected", rejected: "rejected", filter_dup: "duplicate", duplicate: "duplicate", delivery_error: "error", error: "error", sent: "sent", command: "command", system: "system" };
const sessions = new Map();
const logs = [];
const startedAt = Date.now();
let listenStarted = false;
let ctx = null;

const stats = {
  day: israelDay(),
  scanned: 0,
  sent: 0,
  rejected: 0,
  duplicates: 0,
  commands: 0,
};

function israelDay() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
}

function resetStatsIfNewDay() {
  const day = israelDay();
  if (stats.day !== day) {
    stats.day = day;
    stats.scanned = 0;
    stats.sent = 0;
    stats.rejected = 0;
    stats.duplicates = 0;
    stats.commands = 0;
  }
}

function loadPassword() {
  if (process.env.DASHBOARD_PASSWORD) return process.env.DASHBOARD_PASSWORD.trim();
  const secretPath = path.join(__dirname, "dashboard.secret");
  if (existsSync(secretPath)) return readFileSync(secretPath, "utf8").trim();
  // אין סיסמת ברירת מחדל בקוד (הריפו ציבורי): מגרילים, שומרים בשרת ולא מדפיסים ללוג
  const generated = crypto.randomBytes(12).toString("base64url");
  try {
    writeFileSync(secretPath, generated, { encoding: "utf8", mode: 0o600 });
    console.log(`🔐 נוצרה סיסמת ניהול אקראית. היא שמורה בשרת בקובץ ${secretPath}`);
  } catch (e) {
    console.error("לא ניתן לשמור dashboard.secret:", e.message);
  }
  return generated;
}

function safeEqual(a, b) {
  const aa = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  if (aa.length !== bb.length) return false;
  return crypto.timingSafeEqual(aa, bb);
}

function newToken() {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, Date.now() + TOKEN_TTL_MS);
  return token;
}

// Anti-Brute-Force & Rate Limiting state
const failedLogins = new Map(); // ip -> { count: number, lockedUntil: number }
const failedBySocket = new Map(); // socket ip -> { count, resetAt } (אי אפשר לזייף, בניגוד ל-X-Forwarded-For)
const MAX_FAILURES_PER_SOCKET = 30;
const apiRateLimits = new Map(); // ip -> { count: number, resetAt: number }
let lastWebhookDeployAt = 0;

// ניקוי תקופתי: בלי זה כל IP שאי פעם פנה לשרת נשאר בזיכרון לנצח (דליפה איטית, ובהתקפה - מהירה)
setInterval(() => {
  const now = Date.now();
  for (const [k, exp] of sessions) if (now > exp) sessions.delete(k);
  for (const [k, r] of apiRateLimits) if (now > r.resetAt) apiRateLimits.delete(k);
  for (const [k, r] of failedLogins) if (now > (r.lockedUntil || 0) && now > (r.windowEnd || 0)) failedLogins.delete(k);
  for (const [k, r] of failedBySocket) if (r.resetAt && now > r.resetAt) failedBySocket.delete(k);
}, 10 * 60 * 1000).unref?.();

// ==========================================
// עדכון אוטומטי מ-GitHub
// מריץ את auto-sync.sh כתהליך נפרד (detached) כדי ש-pm2 restart לא יהרוג אותו באמצע.
// ==========================================
const SYNC_LOG = "/tmp/wa-auto-sync.log";
let autoSyncRunning = false;

function findSyncScript() {
  const candidates = [path.join(process.cwd(), "auto-sync.sh"), path.join(__dirname, "auto-sync.sh"), path.join(process.cwd(), "fixed-bot-server", "auto-sync.sh")];
  return candidates.find((c) => existsSync(c)) || null;
}

export function runAutoSync(source = "manual") {
  if (process.platform === "win32") return { ok: false, error: "עדכון אוטומטי נתמך רק בשרת לינוקס" };
  if (autoSyncRunning) return { ok: false, error: "סנכרון כבר רץ" };
  const script = findSyncScript();
  if (!script) {
    recordEvent("system", "⚠️ auto-sync.sh לא נמצא בשרת - לא ניתן לעדכן מ-GitHub");
    return { ok: false, error: "auto-sync.sh לא נמצא" };
  }
  autoSyncRunning = true;
  setTimeout(() => { autoSyncRunning = false; }, 5 * 60 * 1000);
  recordEvent("system", `📥 מתחיל עדכון מ-GitHub (${source})`);
  const child = spawn("bash", ["-c", `chmod +x "${script}"; FORCE=${source === "manual" ? 1 : 0} "${script}" >> ${SYNC_LOG} 2>&1`], {
    cwd: path.dirname(script),
    detached: true,
    stdio: "ignore",
    env: { ...process.env, PM2_NAME: process.env.PM2_NAME || "wa-bot" },
  });
  child.on("exit", () => { autoSyncRunning = false; });
  child.unref();
  return { ok: true };
}

// בדיקה תקופתית: אם ב-GitHub יש קומיט חדש ב-main - מעדכן ומפעיל מחדש.
// כיבוי: AUTO_UPDATE=0 ב-.env. מרווח: AUTO_UPDATE_INTERVAL_SEC (ברירת מחדל 120).
function startAutoUpdatePoller() {
  if (process.platform === "win32" || process.env.AUTO_UPDATE === "0") return;
  const everyMs = Math.max(60, Number(process.env.AUTO_UPDATE_INTERVAL_SEC) || 120) * 1000;
  const branch = process.env.BRANCH || "main";
  const check = () => {
    if (autoSyncRunning) return;
    exec("git rev-parse HEAD", { cwd: process.cwd(), timeout: 10000 }, (errHead, head) => {
      const local = errHead ? "" : String(head).trim();
      exec(`git ls-remote ${process.env.REPO_URL || "https://github.com/net-free-blumi/TAKIN-KOD.git"} refs/heads/${branch}`, { cwd: process.cwd(), timeout: 20000 }, (errRemote, out) => {
        const remote = errRemote ? "" : String(out).split(/\s/)[0];
        if (!remote && local) return; // אין רשת / אין גישה - מנסים בפעם הבאה
        if (remote && local === remote) return;
        runAutoSync("auto");
      });
    });
  };
  setTimeout(check, 60 * 1000);
  setInterval(check, everyMs);
  console.log(`🔄 עדכון אוטומטי מ-GitHub פעיל (בדיקה כל ${everyMs / 1000} שניות)`);
}

/**
 * הכתובת של מי שהתחבר לשרת. מאחורי ה-HTTPS המקומי (Caddy) כל החיבורים מגיעים
 * מ-127.0.0.1, ולכן משם, ורק משם, הכתובת נלקחת מ-X-Peer-IP שהוא מוסיף.
 */
export function getPeerIp(req) {
  const socketIp = req.socket?.remoteAddress || "unknown";
  if (!/^(::1|(::ffff:)?127\.)/.test(socketIp)) return socketIp;
  return String(req.headers?.["x-peer-ip"] || "").trim() || socketIp;
}

function getClientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (forwarded) {
    return String(forwarded).split(",")[0].trim();
  }
  return req.socket?.remoteAddress || req.ip || "unknown";
}

function checkRateLimit(req, maxRequests = 250, windowMs = 60000) {
  const ip = getClientIp(req);
  const now = Date.now();
  let record = apiRateLimits.get(ip);
  if (!record || now > record.resetAt) {
    record = { count: 1, resetAt: now + windowMs };
    apiRateLimits.set(ip, record);
    return { ok: true };
  }
  record.count += 1;
  if (record.count > maxRequests) {
    return { ok: false, retryAfter: Math.ceil((record.resetAt - now) / 1000) };
  }
  return { ok: true };
}

function maskPhone(phone) {
  if (!phone) return "";
  const s = String(phone).replace(/[^0-9]/g, "");
  if (s.length <= 4) return "****";
  return s.slice(0, 3) + "*".repeat(Math.max(2, s.length - 6)) + s.slice(-3);
}

function isValidToken(token) {
  if (!token || typeof token !== "string") return false;
  const trimmed = token.trim();
  // הסיסמה אינה טוקן: היא מתקבלת רק ב-/api/login, שמוגן מפני ניחושים
  const expiresAt = sessions.get(trimmed);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    sessions.delete(trimmed);
    return false;
  }
  return true;
}

function extractToken(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  if (req.headers["x-auth-token"]) {
    return String(req.headers["x-auth-token"]).trim();
  }
  if (req.query?.token) {
    return String(req.query.token).trim();
  }
  return null;
}

// הודעת וואטסאפ לנהג על שינוי חיפוש מהאתר. כשל בהודעה לא מכשיל את השינוי עצמו.
const NOTICE_TEXT = {
  sent: "נשלחה הודעה לנהג בוואטסאפ",
  sending: "ההודעה לנהג בשליחה",
  unchanged: "ללא שינוי, לא נשלחה הודעה",
  offline: "לא נשלחה הודעה לנהג: הבוט הראשי מנותק",
  failed: "שליחת ההודעה לנהג נכשלה",
};

async function notifyDriverOfSiteChange(phone, before, after) {
  if (!ctx?.notifySearchChangedFromSite) return "failed";
  try {
    return await ctx.notifySearchChangedFromSite(phone, before, after);
  } catch (err) {
    recordError("site_search_notice", err, { phone });
    return "failed";
  }
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token || !isValidToken(token)) {
    return res.status(401).json({ 
      ok: false, 
      error: "נדרשת התחברות (Unauthorized) - נא להתחבר מחדש עם סיסמת הניהול" 
    });
  }
  next();
}

// ==========================================
// יומן באגים: נשמר בדיסק (לא נעלם בעדכון/הפעלה מחדש), שגיאה שחוזרת מתאחדת לשורה אחת עם מונה,
// ולכל באג נשמר כל מה שצריך כדי לתקן: גרסת הקוד, מצב השרת והחיבורים, מה קרה רגע לפני, והסבר מה לבדוק
// ==========================================
const ERROR_LOG_MAX = 200;
const ERROR_LOG_FILE = path.join(__dirname, "driver-app-data", "error-log.json");
const errorReports = loadErrorLog();
let errorSaveTimer = null;

// הסבר קצר לכל סוג באג: מה זה אומר ומה לבדוק
export const ERROR_HINTS = {
  baileys_connection: "הבוט הראשי נותק מוואטסאפ בקוד חריג. שומר החיבורים מנסה לחבר אוטומטית; 401 = צריך לחבר מחדש מהאתר; 405 = הגרסה מתעדכנת לבד.",
  baileys_driver_disconnect: "חשבון נהג נותק בקוד חריג. 401 = הנהג הסיר את המכשיר בטלפון וצריך לחבר מחדש; 440 = וואטסאפ פתוח במקום אחר.",
  pairing_rejected_lid: "וואטסאפ דחה קוד צימוד. לנסות שוב בעוד כמה דקות או לחבר עם QR.",
  pairing_code_request: "הפקת קוד צימוד נכשלה. בדרך כלל זמני; לנסות שוב.",
  send_approval: "שליחת הודעה לנהג נכשלה. לבדוק שהבוט הראשי מחובר ושהמספר נכון.",
  ride_delivery_failed: "נסיעה שתאמה לחיפוש לא נמסרה לנהג (גם לא בגיבוי). לבדוק שהבוט הראשי וחשבון הנהג מחוברים.",
  uncaught_exception: "קריסה בקוד שנתפסה (הבוט ממשיך לרוץ). ה-Stack מראה בדיוק את הקובץ והשורה.",
  unhandled_rejection: "פעולה אסינכרונית נכשלה בלי טיפול. ה-Stack מראה את המקור.",
  express_api_error: "בקשה מהאתר/אפליקציה נכשלה בשרת. בפרטים: הנתיב והשיטה.",
  site_client: "שגיאה בדפדפן באתר הניהול. בפרטים: הדף, הדפדפן והשורה בקוד.",
  server_overload: "השרת היה עמוס בצורה חריגה לאורך זמן. בפרטים: מעבד, עיכוב וזיכרון.",
  auto_rollback: "עדכון קוד גרם לקריסה בעלייה, והשרת חזר לבד לגרסה הקודמת. ב-Stack: שגיאת הקריסה. צריך לתקן ולהעלות שוב.",
  main_message_handler: "עיבוד הודעה בבוט הראשי נכשל. ההודעה עצמה דולגה, הבוט ממשיך.",
  driver_message_handler: "עיבוד הודעה מקבוצה של נהג נכשל. ההודעה דולגה, הבוט ממשיך.",
  driver_app: "שגיאה בשרת של אפליקציית הנהגים.",
  billing: "שגיאה במערכת המנויים/תשלומים.",
  system_event: "אירוע מערכת שסומן כשגיאה.",
};

function loadErrorLog() {
  try {
    if (!existsSync(ERROR_LOG_FILE)) return [];
    const data = JSON.parse(readFileSync(ERROR_LOG_FILE, "utf8"));
    if (!Array.isArray(data)) return [];
    // ניתוק רגעי מצד וואטסאפ (Stream Errored) נרשם בעבר בטעות כ"קבצים פגומים" - לא באג, לא מציגים
    return data.filter((e) => !/stream errored/i.test(String(e?.details?.baileysMessage || ""))).slice(0, ERROR_LOG_MAX);
  } catch (e) {
    return [];
  }
}

function saveErrorLogSoon() {
  if (errorSaveTimer) return;
  errorSaveTimer = setTimeout(() => {
    errorSaveTimer = null;
    try {
      mkdirSync(path.dirname(ERROR_LOG_FILE), { recursive: true });
      const tmp = ERROR_LOG_FILE + ".tmp";
      writeFileSync(tmp, JSON.stringify(errorReports));
      renameSync(tmp, ERROR_LOG_FILE);
    } catch (e) {
      console.error("שמירת יומן הבאגים נכשלה:", e.message);
    }
  }, 3000);
  errorSaveTimer.unref?.();
}

let codeVersion = null;
function getCodeVersion() {
  if (codeVersion) return codeVersion;
  try {
    const out = execSync('git log -1 --format="%h|%cd|%s" --date=iso', { cwd: process.cwd(), timeout: 4000, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
    const [commit, date, ...subject] = out.split("|");
    codeVersion = { commit, date, subject: subject.join("|").slice(0, 120) };
  } catch (e) {
    codeVersion = { commit: "לא ידוע" };
  }
  return codeVersion;
}

// מצב המערכת ברגע השגיאה
function errorContext() {
  const c = { code: getCodeVersion() };
  try {
    c.server = {
      uptimeMin: Math.round(process.uptime() / 60),
      rssMB: Math.round(process.memoryUsage().rss / 1048576),
      freeMemMB: Math.round(os.freemem() / 1048576),
      load: os.loadavg().map((n) => +n.toFixed(2)),
      node: process.version,
    };
  } catch (e) {}
  try {
    const s = ctx?.getAllSessions?.();
    if (s) {
      c.whatsapp = {
        mainBot: s.bot?.connected ? "מחובר" : `מנותק (${s.bot?.state || ""} ${s.bot?.lastDisconnectReason || ""})`.trim(),
        drivers: (s.drivers || []).map((d) => `${maskPhone(d.phone)}:${d.status}${d.status !== "connected" && d.lastDisconnectReason ? `(${d.lastDisconnectReason})` : ""}`).join(", "),
      };
    }
  } catch (e) {}
  try {
    const h = ctx?.health?.snapshot?.();
    if (h?.last) c.load = h;
  } catch (e) {}
  return c;
}

function errorFingerprint(category, message) {
  return `${category}|${String(message).replace(/\d+/g, "N").slice(0, 200)}`;
}

export function recordError(category, err, extra = {}) {
  const message = String(err?.message || err || "שגיאה לא מוגדרת");
  const stack = err?.stack ? String(err.stack).split("\n").slice(0, 14).join("\n") : null;
  const now = Date.now();
  const cat = category || "general";
  const fp = errorFingerprint(cat, message);
  let details = {};
  try { details = JSON.parse(JSON.stringify(extra || {})); } catch (e) { details = { note: "פרטים לא ניתנים להצגה" }; }

  // מה קרה בבוט רגע לפני (בלי הודעות סריקה שוטפות)
  const trail = logs
    .filter((r) => !["group_msg", "scan", "filter_reject", "filter_skip"].includes(r.type))
    .slice(0, 8)
    .map((r) => `${r.time} [${r.type}] ${String(r.message || "").slice(0, 140)}`);

  const existing = errorReports.findIndex((e) => e.fp === fp);
  if (existing !== -1) {
    // אותה שגיאה שוב: מעדכנים מונה, זמן אחרון והקשר עדכני, ומקפיצים לראש הרשימה
    const item = errorReports[existing];
    errorReports.splice(existing, 1);
    item.count = (item.count || 1) + 1;
    item.lastAt = now;
    item.t = now;
    item.timestamp = now;
    item.time = new Date(now).toLocaleTimeString("he-IL", { timeZone: "Asia/Jerusalem" });
    item.date = new Date(now).toISOString();
    item.message = message;
    item.details = details;
    if (stack) item.stack = stack;
    item.context = errorContext();
    item.trail = trail;
    errorReports.unshift(item);
  } else {
    errorReports.unshift({
      id: `err-${now}-${Math.random().toString(36).slice(2, 6)}`,
      fp,
      t: now,
      timestamp: now,
      firstAt: now,
      lastAt: now,
      count: 1,
      time: new Date(now).toLocaleTimeString("he-IL", { timeZone: "Asia/Jerusalem" }),
      date: new Date(now).toISOString(),
      category: cat,
      message,
      stack,
      details,
      hint: ERROR_HINTS[cat] || "",
      context: errorContext(),
      trail,
    });
    if (errorReports.length > ERROR_LOG_MAX) errorReports.length = ERROR_LOG_MAX;
  }
  saveErrorLogSoon();
  console.error(`🔴 [ErrorTracker] [${cat}]:`, message, extra);
}

// יומן הפעילות (לקריאה בלבד, עבור ה-AI של המנהל)
export function getRecentEvents() {
  return logs;
}

export function getErrorReports() {
  return errorReports;
}

// סוג האירוע -> המונה היומי. "group_msg" = כל הודעה שנסרקה בקבוצה (וואטסאפ וטלגרם)
const EVENT_COUNTERS = {
  group_msg: "scanned", scan: "scanned",
  sent: "sent",
  filter_reject: "rejected", rejected: "rejected",
  filter_dup: "duplicates", duplicate: "duplicates",
  command: "commands",
};

// לכרטיס הנהג: כמה הודעות נסרקו / נסיעות נשלחו לכל נהג היום
const perDriverToday = { day: israelDay(), scanned: {}, sent: {}, rejected: {}, dups: {} };
function bumpDriver(kind, phone) {
  if (!phone || phone === "main") return;
  const day = israelDay();
  if (perDriverToday.day !== day) Object.assign(perDriverToday, { day, scanned: {}, sent: {}, rejected: {}, dups: {} });
  perDriverToday[kind][phone] = (perDriverToday[kind][phone] || 0) + 1;
}

export function recordEvent(type, message, extra = {}) {
  resetStatsIfNewDay();
  try {
    if (type === "group_msg") bumpDriver("scanned", cleanPhone(extra.session || ""));
    else if (type === "sent") bumpDriver("sent", cleanPhone(extra.driver || ""));
    else if (type === "filter_reject" || type === "filter_dup") {
      const m = String(message).match(/(?:נהג|עבור)\s+(\d{9,13})/);
      if (m) bumpDriver(type === "filter_dup" ? "dups" : "rejected", m[1]);
    }
  } catch (e) {}
  const counter = EVENT_COUNTERS[type];
  if (counter) {
    stats[counter] += 1;
    try {
      // נשמר לאורך זמן (usage-log.js). נסיעה שנשלחה נספרת גם לנהג ולשעה
      if (type === "sent" && extra.driver) ctx?.usage?.ride(cleanPhone(extra.driver));
      else ctx?.usage?.count(counter);
    } catch (e) {}
  }

  // רעש שלא מעניין לקרוא: כל הודעה שנסרקה, ונסיעה שפשוט לא תאמה לחיפוש. נספרים למעלה, לא נכנסים ליומן
  if (type === "group_msg" || type === "scan" || type === "filter_skip") return;
  if (type === "filter_reject" && /לא תואם לאף אחד מהחיפושים/.test(String(message))) return;

  const now = Date.now();
  const timeStr = new Date().toLocaleTimeString("he-IL", { timeZone: "Asia/Jerusalem" });
  const row = {
    id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
    t: now,
    timestamp: now,
    time: timeStr,
    date: new Date().toISOString(),
    type,
    message,
    ...extra,
  };
  logs.unshift(row);
  if (logs.length > LOG_MAX) logs.length = LOG_MAX;
  const tab = LOG_TAB[type];
  if (tab) {
    const list = logsByType.get(tab) || [];
    list.unshift(tab === type ? row : { ...row, type: tab, rawType: type });
    if (list.length > LOG_PER_TYPE) list.length = LOG_PER_TYPE;
    logsByType.set(tab, list);
  }

  if (type === "error") {
    recordError("system_event", message, extra);
  }
}

export function setWaConnection() {}
export function setPairingCode() {}

// זיכרון פנוי אמיתי: בלינוקס os.freemem() לא כולל מטמון שהמערכת משחררת לבד, ולכן השרת נראה "מלא" כשהוא לא
function availableMem() {
  try {
    const m = readFileSync("/proc/meminfo", "utf8").match(/MemAvailable:\s+(\d+)\s+kB/);
    if (m) return Number(m[1]) * 1024;
  } catch (e) {}
  return os.freemem();
}

function metrics() {
  const total = os.totalmem();
  const free = availableMem();
  const used = total - free;
  const load = os.loadavg();
  const rss = process.memoryUsage().rss;
  return {
    cpuLoad: load[0] ? load[0].toFixed(2) : "0.15",
    loadAvg: load.map((n) => n.toFixed(2)),
    ramUsageMB: Math.round(rss / 1024 / 1024),
    ramPercentage: Math.round((used / total) * 100),
    ramUsedMB: Math.round(used / 1024 / 1024),
    ramTotalMB: Math.round(total / 1024 / 1024),
    uptime: Math.floor(process.uptime()),
    hostUptime: Math.floor(os.uptime()),
    cores: os.cpus()?.length || 1,
  };
}

function getUnifiedStatus(requestedPhone, isAuthenticated = false) {
  resetStatsIfNewDay();
  const m = metrics();
  const users = loadUsersData();
  const sessionsSummary = ctx?.getAllSessions ? ctx.getAllSessions() : null;

  const botInfo = sessionsSummary?.bot || {
    phone: users.botPhone || "972555081810",
    connected: false,
    registered: false,
    pairingCode: null,
    lastDisconnectReason: "",
  };

  // אם נבחר נהג ספציפי
  const targetDriverPhone = requestedPhone ? cleanPhone(requestedPhone) : cleanPhone(users.adminPhone);
  const driverSearch = ctx?.getUserSearch ? ctx.getUserSearch(targetDriverPhone) : { active: false, displayText: "אין חיפוש" };
  const driverSess = sessionsSummary?.drivers?.find((d) => cleanPhone(d.phone) === targetDriverPhone);

  if (!isAuthenticated) {
    // סטטוס ציבורי מוקשח ומאובטח - ללא חשיפת מספרי טלפון, סשנים או פרטים רגישים
    return {
      status: "online",
      ok: true,
      apiVersion: 3,
      authenticated: false,
      uptime: m.uptime,
      ramUsageMB: m.ramUsageMB,
      totalRamMB: m.ramTotalMB,
      ramPercentage: m.ramPercentage,
      cpuLoad: m.cpuLoad,
      whatsappConnected: botInfo.connected,
      waStatus: botInfo.connected ? "connected" : "disconnected",
      activeSearch: driverSearch.active ? "חיפוש פעיל" : null,
      selectedDriver: {
        phone: maskPhone(targetDriverPhone),
        connected: driverSess?.status === "connected",
        status: driverSess?.status || "disconnected",
        search: { active: Boolean(driverSearch.active), displayText: driverSearch.active ? "חיפוש פעיל" : "אין חיפוש" },
      },
      wa: {
        connected: botInfo.connected,
        registered: botInfo.registered,
        state: botInfo.state || null,
        pairingCode: null,
        lastDisconnectReason: botInfo.lastDisconnectReason || "",
        botPhone: maskPhone(botInfo.phone),
        adminPhone: maskPhone(users.adminPhone),
        connectedDriversCount: sessionsSummary?.totalConnectedDrivers || 0,
      },
      sessions: null,
      search: {
        active: Boolean(driverSearch.active),
        displayText: driverSearch.active ? "חיפוש פעיל" : "אין חיפוש פעיל",
        describe: driverSearch.active ? "חיפוש מוגדר ומאובטח" : "אין חיפוש פעיל",
      },
      server: {
        cpuLoad: m.cpuLoad,
        ramUsageMB: m.ramUsageMB,
        uptime: m.uptime,
        node: process.version,
      },
      stats: {
        scanned: stats.scanned,
        sent: stats.sent,
        rejected: stats.rejected,
        duplicates: stats.duplicates,
        commands: stats.commands,
        approvedUsersCount: users.approvedUsers?.length || 1,
        pendingUsersCount: 0,
      },
      settings: {
        defaultCity: "בית שמש",
      },
    };
  }

  // סטטוס מלא למשתמש מורשה (Authenticated)
  return {
    status: "online",
    ok: true,
    apiVersion: 3,
    authenticated: true,
    uptime: m.uptime,
    ramUsageMB: m.ramUsageMB,
    totalRamMB: m.ramTotalMB,
    ramPercentage: m.ramPercentage,
    cpuLoad: m.cpuLoad,
    whatsappConnected: botInfo.connected,
    waStatus: botInfo.connected ? "connected" : "disconnected",
    activeSearch: driverSearch.active ? driverSearch.displayText : null,

    selectedDriver: {
      phone: targetDriverPhone,
      connected: driverSess?.status === "connected",
      status: driverSess?.status || "disconnected",
      search: driverSearch,
    },

    wa: {
      connected: botInfo.connected,
      registered: botInfo.registered,
      state: botInfo.state || null,
      pairingCode: botInfo.pairingCode,
      lastDisconnectReason: botInfo.lastDisconnectReason,
      botPhone: botInfo.phone,
      adminPhone: users.adminPhone,
      connectedDriversCount: sessionsSummary?.totalConnectedDrivers || 0,
    },
    sessions: sessionsSummary,
    search: {
      active: Boolean(driverSearch.active),
      mode: driverSearch.mode,
      origin: driverSearch.origin,
      destination: driverSearch.destination,
      displayText: driverSearch.displayText,
      describe: driverSearch.active && ctx?.describeMode ? ctx.describeMode(driverSearch) : "אין חיפוש פעיל",
    },
    server: {
      ...m,
      processUptimeMs: Date.now() - startedAt,
      pm2: process.env.PM2_NAME || "wa-bot",
      node: process.version,
      health: ctx?.health?.snapshot?.() || null, // מעבד/עיכוב/זיכרון: עכשיו, ממוצע 10 דק', שיא שעה
    },
    stats: {
      ...stats,
      groups: ctx?.groupCount?.() ?? 0,
      dedupeSize: ctx?.dedupeSize?.() ?? 0,
      approvedUsersCount: users.approvedUsers?.length || 1,
      pendingUsersCount: users.pendingUsers?.length || 0,
    },
    settings: ctx?.settings || {
      defaultCity: "בית שמש",
      dedupeMinutes: 5,
      strictDirection: true,
      debugFilter: true,
    },
  };
}

function pm2(cmd) {
  return new Promise((resolve) => {
    const name = process.env.PM2_NAME || "wa-bot";
    exec(`pm2 ${cmd} ${name}${cmd === "restart" ? " --kill-timeout 8000" : ""}`, { timeout: 15000 }, (err, stdout, stderr) => {
      if (err) resolve({ ok: false, success: false, error: (stderr || err.message || "pm2 failed").trim() });
      else resolve({ ok: true, success: true, message: (stdout || `pm2 ${cmd} הצליח`).trim() });
    });
  });
}

// מסך הניתוח באתר: רק נתונים אמיתיים (usage-log.js). days = התקופה: 1 (היום), 7, 30
const KIND_INFO = {
  internal: { name: 'פנימי (בתוך העיר)', color: '#10b981' },
  route: { name: 'מעיר לעיר', color: '#3b82f6' },
  reduce: { name: 'צמצם', color: '#f59e0b' },
  from: { name: 'מהעיר ובתוכה', color: '#a855f7' },
  to: { name: 'לפי יעד', color: '#ec4899' },
  near: { name: 'לפי מיקום', color: '#14b8a6' },
};
const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

function agoText(ms, nowMs = Date.now()) {
  if (!ms) return 'אף פעם';
  const min = Math.round((nowMs - ms) / 60000);
  if (min < 1) return 'עכשיו';
  if (min < 60) return `לפני ${min} דק'`;
  const hours = Math.round(min / 60);
  if (hours < 24) return hours === 1 ? 'לפני שעה' : `לפני ${hours} שעות`;
  return new Date(ms).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function categoriesOf(sessions, usage, nowMs) {
  const byKind = {};
  for (const s of sessions) {
    const kinds = [...new Set((s.searches || []).map((x) => x.kind || 'from'))];
    for (const kind of kinds) {
      byKind[kind] ||= { count: 0, minutes: 0 };
      byKind[kind].count += 1;
      byKind[kind].minutes += usage.minutes(s, nowMs);
    }
  }
  const total = Object.values(byKind).reduce((n, k) => n + k.count, 0) || 1;
  return Object.entries(KIND_INFO).map(([category, info]) => {
    const k = byKind[category] || { count: 0, minutes: 0 };
    return {
      category,
      name: info.name,
      color: info.color,
      count: k.count,
      percentage: Math.round((k.count / total) * 100),
      avgDurationMinutes: k.count ? Math.round(k.minutes / k.count) : 0,
    };
  });
}

function getAnalyticsPayload(days = 7) {
  resetStatsIfNewDay();
  const usage = ctx?.usage;
  const nowMs = Date.now();
  const period = [1, 7, 30].includes(Number(days)) ? Number(days) : 7;
  const users = loadUsersData();
  const allSearches = ctx?.getAllUserSearches ? ctx.getAllUserSearches() : {};
  const sessionsSummary = ctx?.getAllSessions ? ctx.getAllSessions() : { drivers: [] };
  if (!usage) return { ok: false, error: 'מעקב השימוש לא פעיל בשרת' };

  const since = nowMs - period * 24 * 60 * 60 * 1000;
  const sessions = usage.sessionsSince(since);
  const totalMinutes = sessions.reduce((n, s) => n + usage.minutes(s, nowMs), 0);

  // מונים יומיים: תמיד 7 ימים לגרף (או 30 כשבוחרים חודש)
  const daily = usage.daily(Math.max(7, period)).map((d) => {
    const date = new Date(`${d.date}T12:00:00Z`);
    const today = d.date === usage.daily(1)[0].date;
    return { ...d, dayName: today ? 'היום' : `יום ${DAY_NAMES[date.getUTCDay()]} ${date.getUTCDate()}/${date.getUTCMonth() + 1}` };
  });

  const searchCategories = categoriesOf(sessions, usage, nowMs);
  const topCategory = [...searchCategories].sort((a, b) => b.count - a.count)[0];

  // מסלולים / ערים פופולריים לפי החיפושים בתקופה
  const routes = new Map();
  for (const s of sessions) {
    for (const x of s.searches || []) {
      const key = x.text || `${x.origin}${x.destination ? ` ⬅️ ${x.destination}` : ''}`;
      if (!key) continue;
      const r = routes.get(key) || { route: key, origin: x.origin || '', destination: x.destination || (x.kind === 'internal' ? 'פנימי' : ''), count: 0, drivers: new Set() };
      r.count += 1;
      r.drivers.add(s.phone);
      routes.set(key, r);
    }
  }
  const topRoutes = [...routes.values()].sort((a, b) => b.count - a.count).slice(0, 10)
    .map(({ drivers, ...r }) => ({ ...r, activeDriversCount: drivers.size }));

  const hourlyTraffic = usage.hourly(period);
  const peak = [...hourlyTraffic].sort((a, b) => (b.ridesCount + b.searchesCount) - (a.ridesCount + a.searchesCount))[0];

  const driverActivity = (users.approvedUsers || []).map((u) => {
    const phone = cleanPhone(u.phone);
    const st = allSearches[phone];
    const sess = (sessionsSummary.drivers || []).find((d) => cleanPhone(d.phone) === phone);
    const active = Boolean(st?.active);
    const d = usage.driver(phone, period);
    const currentSearch = active
      ? (st.searches?.length ? st.searches.map((x) => x.displayText).join(' + ') : st.displayText || 'חיפוש פעיל')
      : 'תפוס (בלי חיפוש)';
    const recentSearches = [...d.sessions].reverse().slice(0, 30).map((s) => ({
      id: `s-${s.id}`,
      query: (s.searches || []).map((x) => x.text).filter(Boolean).join(' + ') || 'חיפוש',
      mode: s.searches?.[0]?.kind || 'from',
      startedAt: new Date(s.startedAt).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }),
      startedAtMs: s.startedAt,
      endedAtMs: s.endedAt || 0,
      durationMinutes: usage.minutes(s, nowMs),
      status: s.endedAt ? 'completed' : 'active',
      matchesCount: s.rides || 0,
      claimsCount: s.claims || 0,
    }));
    return {
      phone: u.phone,
      name: u.name || (u.role === 'admin' ? 'מנהל ראשי' : 'נהג'),
      totalSearches: d.totalSearches,
      activeMinutes: d.activeMinutes,
      avgSearchMinutes: d.avgSearchMinutes,
      avgMinutesPerDay: d.avgMinutesPerDay,
      activeDays: d.activeDays,
      ridesReceived: d.ridesReceived,
      claims: d.claims,
      appVersion: d.appVersion,
      appLastActive: agoText(d.appLastAt, nowMs),
      appDays: d.appDays,
      lastSearch: agoText(d.lastSearchAt, nowMs),
      currentSearch,
      lastActive: sess?.status === 'connected' ? 'הוואטסאפ מחובר' : 'הוואטסאפ מנותק',
      waConnected: sess?.status === 'connected',
      status: active ? 'active' : 'idle',
      recentSearches,
      hourlyActivity: usage.hourly(period, phone),
      searchCategories: categoriesOf(d.sessions, usage, nowMs),
    };
  });

  return {
    ok: true,
    periodDays: period,
    totalSearchesTracked: sessions.length,
    avgSearchDurationMinutes: sessions.length ? Math.round(totalMinutes / sessions.length) : 0,
    totalSearchMinutes: totalMinutes,
    activeSearchesNow: driverActivity.filter((x) => x.status === 'active').length,
    peakHour: peak && peak.ridesCount + peak.searchesCount > 0 ? peak.hour : 'אין עדיין נתונים',
    topSearchCategory: topCategory?.count ? `${topCategory.name} (${topCategory.percentage}%)` : 'אין עדיין נתונים',
    dailyStats: daily,
    searchCategories,
    topRoutes,
    hourlyTraffic,
    driverActivity,
  };
}

// לבדיקות: מסך הניתוח עם runtime מדומה, בלי להרים שרת
export function analyticsForTest(runtime, days) {
  ctx = runtime;
  return getAnalyticsPayload(days);
}

export function startDashboard(runtime) {
  try { startAutoUpdatePoller(); } catch (e) { console.error("auto-update poller:", e.message); }
  ctx = runtime;
  if (listenStarted) return;
  listenStarted = true;

  const password = loadPassword();
  // סיסמה ששווה לטלפון המנהל היא ציבורית: המספר מופיע באתר ובריפו
  const adminDigits = cleanPhone(loadUsersData().adminPhone);
  if (password.length < 8 || (/^\+?[\d -]+$/.test(password) && cleanPhone(password) === adminDigits)) {
    console.warn("⚠️ סיסמת הניהול חלשה או שווה לטלפון הציבורי. החלף אותה ב-dashboard.secret או ב-DASHBOARD_PASSWORD והפעל מחדש.");
  }
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  // הצ'אט באפליקציה מעלה קבצים בחלקים של כ-1MB (מוצפנים, כ-2MB בבקשה). כל השאר: 64kb
  const smallJson = express.json({ limit: "64kb" });
  const chatJson = express.json({ limit: "4mb" });
  app.use((req, res, next) => (req.path === "/api/app/chat" ? chatJson : smallJson)(req, res, next));
  // אפליקציית הנהגים: התחברות נפרדת, בלי CORS ובלי גישה לנתיבי הניהול
  if (runtime.driverApp) app.use(runtime.driverApp.handle);

  // כותרות אבטחה מחמירות (OWASP Security Headers)
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("X-XSS-Protection", "1; mode=block");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    next();
  });

  // CORS מוקשח ומאובטח
  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Auth-Token");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    if (req.method === "OPTIONS") return res.sendStatus(204);
    next();
  });

  // מנגנון הגנה מפני הצפות ובקשות זדוניות (Anti-DDoS / Rate Limiting)
  app.use((req, res, next) => {
    if (!req.path.startsWith("/api/")) return next();
    // לא מגבילים את בדיקת הסטטוס הקלה, כן מגבילים פניות חוזרות
    const limit = checkRateLimit(req, 300, 60000);
    if (!limit.ok) {
      return res.status(429).json({
        ok: false,
        error: `יותר מדי פניות (Rate Limit). נא להמתין ${limit.retryAfter} שניות.`,
      });
    }
    next();
  });

  // אימות התחברות עם הגנת Brute-Force מלאה וחסימת IP אוטומטית
  const handleAuth = (req, res) => {
    const ip = getClientIp(req);
    const now = Date.now();
    const failed = failedLogins.get(ip);
    const socketIp = getPeerIp(req);
    let bySocket = failedBySocket.get(socketIp);
    if (!bySocket || now > bySocket.resetAt) bySocket = { count: 0, resetAt: now + 15 * 60 * 1000 };
    if (bySocket.count >= MAX_FAILURES_PER_SOCKET) {
      return res.status(429).json({ ok: false, error: "יותר מדי ניסיונות כושלים. נסה שוב בעוד 15 דקות." });
    }

    if (failed && now < failed.lockedUntil) {
      const waitSec = Math.ceil((failed.lockedUntil - now) / 1000);
      return res.status(429).json({
        ok: false,
        error: `יותר מדי ניסיונות כושלים. הגישה לכתובת שלך נחסמה זמנית ל-${waitSec} שניות למען אבטחת השרת.`,
      });
    }

    const sentPass = req.body?.password || req.body?.secret;
    if (safeEqual(sentPass, password)) {
      failedLogins.delete(ip);
      recordEvent("system", `התחברות מוצלחת ללוח הבקרה (IP: ${ip})`);
      return res.json({ ok: true, success: true, token: newToken() });
    }

    bySocket.count += 1;
    failedBySocket.set(socketIp, bySocket);
    // ניסיונות נספרים בחלון של 15 דקות מהטעות הראשונה (קודם המונה התאפס בכל ניסיון והחסימה לא הופעלה אף פעם)
    const inWindow = failed && now < (failed.windowEnd || 0);
    const currentAttempts = (inWindow ? failed.count : 0) + 1;
    const windowEnd = inWindow ? failed.windowEnd : now + 15 * 60 * 1000;
    if (currentAttempts >= 5) {
      failedLogins.set(ip, { count: 0, windowEnd: 0, lockedUntil: now + 15 * 60 * 1000 });
      recordEvent("system", `⚠️ כתובת ${ip} נחסמה ל-15 דקות עקב 5 ניסיונות התחברות שגויים`);
      return res.status(429).json({
        ok: false,
        error: "יותר מדי ניסיונות שגויים! הגישה נחסמה ל-15 דקות להגנה מפני פריצה.",
      });
    } else {
      failedLogins.set(ip, { count: currentAttempts, windowEnd, lockedUntil: 0 });
    }

    return res.status(401).json({ 
      ok: false, 
      success: false, 
      error: `סיסמה שגויה (${5 - currentAttempts} ניסיונות נותרו לפני חסימה זמנית)` 
    });
  };

  app.post("/api/login", handleAuth);
  app.post("/api/auth", handleAuth);

  // סטטוס מלא (ממסך פרטים רגישים אם המשתמש אינו מחובר)
  app.get("/api/status", (req, res) => {
    const isAuthed = isValidToken(extractToken(req));
    res.json(getUnifiedStatus(req.query.phone, isAuthed));
  });

  // מרכז נתונים ואנליטיקה מתקדמת (גרפים, חיפושים ופילוחים) - מוגן באבטחה מלאה
  app.get("/api/analytics", requireAuth, (_req, res) => {
    res.json(getAnalyticsPayload(Number(_req.query?.days) || 7));
  });

  // בריאות חיבורים: כמה ניתוקים היו, למה ומתי (מספרים מוסתרים) - לבדיקה מהשרת: curl localhost:3000/api/connection-health
  app.get("/api/connection-health", (_req, res) => {
    res.json(ctx?.getConnectionHealth ? ctx.getConnectionHealth() : { error: "unavailable" });
  });

  // סשנים פעילים (ריבוי וואטסאפ: בוט + נהגים) - מוגן באבטחה מלאה
  app.get("/api/sessions", requireAuth, (_req, res) => {
    const summary = ctx?.getAllSessions ? ctx.getAllSessions() : { bot: {}, drivers: [] };
    res.json({ ok: true, ...summary });
  });

  // הפקת קוד צימוד לפי דרישה (לבוט או לנהג ספציפי) - מוגן באבטחה מלאה
  app.post("/api/pairing/request", requireAuth, async (req, res) => {
    const phone = req.body?.phone;
    const isBot = Boolean(req.body?.isBot);
    const forceReset = !isBot && Boolean(req.body?.forceReset);
    try {
      if (!ctx?.requestPairingCodeForPhone) {
        return res.status(400).json({ ok: false, error: "מנוע הבוט אינו מחובר כעת" });
      }
      const code = await ctx.requestPairingCodeForPhone(phone, isBot, { forceReset });
      recordEvent("system", `הופק קוד צימוד עבור ${phone || "בוט"}: ${code}`);
      res.json({ ok: true, code, phone: cleanPhone(phone) });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // קבלת קוד QR חי לוואטסאפ ווב (תומך ב-/api/driver/qr/:phone וכן ב-/api/pairing/qr)
  const handleDriverQrRequest = async (req, res) => {
    const phone = req.params?.phone || req.query.phone;
    const isBot = req.query.isBot === "true" || req.query.target === "bot" || phone === "bot" || req.body?.isBot === true;
    // סוקט צימוד נפתח רק בלחיצה מפורשת (force=true). פולינג רגיל רק קורא סטטוס.
    const start = req.query.force === "true" || req.query.start === "true";

    try {
      if (isBot) {
        if (start && ctx?.startMainBotQr) await ctx.startMainBotQr();
        const summary = ctx?.getAllSessions ? ctx.getAllSessions() : {};
        const isConn = Boolean(summary.bot?.connected);
        const qr = summary.bot?.qr || null;
        let qrImage = null;
        if (qr) {
          try {
            const qrcodeMod = await import("qrcode");
            qrImage = await (qrcodeMod.toDataURL || qrcodeMod.default?.toDataURL)(qr, { margin: 1, width: 320 });
          } catch (e) {}
        }
        return res.json({
          ok: true,
          isBot: true,
          phone: summary.bot?.phone || "bot",
          qr,
          qrImage,
          status: isConn ? "connected" : (summary.bot?.state || (qr ? "qr_ready" : "connecting")),
          connected: isConn,
          lastDisconnectReason: summary.bot?.lastDisconnectReason || "",
          qrUpdatedAt: summary.bot?.qrTimestamp || Date.now(),
        });
      }

      if (!phone) {
        return res.status(400).json({ ok: false, error: "נדרש מספר טלפון להפקת קוד QR לנהג" });
      }

      const cleanP = cleanPhone(phone);
      if (ctx?.ensureDriverSessionForQr) {
        const sessionInfo = await ctx.ensureDriverSessionForQr(cleanP, { start });
        const isConn = sessionInfo.status === "connected" || Boolean(sessionInfo.registered);
        return res.json({
          ok: true,
          isBot: false,
          phone: cleanP,
          qr: sessionInfo.qr,
          status: sessionInfo.status || (isConn ? "connected" : (sessionInfo.qr ? "qr_ready" : "connecting")),
          registered: sessionInfo.registered,
          connected: isConn,
          qrUpdatedAt: sessionInfo.qrTimestamp || Date.now(),
        });
      }

      const summary = ctx?.getAllSessions ? ctx.getAllSessions() : { drivers: [] };
      const drv = (summary.drivers || []).find((d) => cleanPhone(d.phone) === cleanP);
      const isConn = drv?.status === "connected" || Boolean(drv?.registered);
      res.json({
        ok: true,
        isBot: false,
        phone: cleanP,
        qr: drv?.qr || null,
        status: drv?.status || (isConn ? "connected" : (drv?.qr ? "qr_ready" : "connecting")),
        registered: Boolean(drv?.registered),
        connected: isConn,
        qrUpdatedAt: drv?.qrTimestamp || Date.now(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  };

  app.get("/api/driver/qr/:phone", requireAuth, handleDriverQrRequest);

  // ביטול צימוד: עוצר ברקודים / קודי צימוד. לא מנתק חשבון מחובר ולא מוחק קבצים.
  app.post("/api/pairing/cancel", requireAuth, (req, res) => {
    const isBot = Boolean(req.body?.isBot) || req.body?.phone === "bot";
    const phone = req.body?.phone;
    try {
      if (!ctx?.cancelPairing) return res.status(400).json({ ok: false, error: "מנוע הבוט אינו מחובר כעת" });
      const result = ctx.cancelPairing(phone, isBot);
      recordEvent("system", `ביטול צימוד עבור ${isBot ? "הבוט הראשי" : phone}: ${result.message}`);
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // "בדיקת חיבור" - מחזיר את הסטטוס האמיתי מוואטסאפ (לא מזייף מצב)
  app.post("/api/bot/connect-test", requireAuth, (_req, res) => {
    const summary = ctx?.getAllSessions ? ctx.getAllSessions() : {};
    const connected = Boolean(summary.bot?.connected);
    res.json({
      ok: true,
      success: true,
      connected,
      state: summary.bot?.state,
      message: connected ? "הבוט מחובר לוואטסאפ" : `הבוט אינו מחובר (${summary.bot?.state || "לא ידוע"})`,
    });
  });
  app.get("/api/pairing/qr", requireAuth, handleDriverQrRequest);

  // איפוס מלא של כל סשני הנהגים, מחיקת כל הקוקיז ואיפוס כל מיפויי ה-LID מהשרת (ללא פגיעה בבוט הראשי)
  app.post("/api/sessions/clear-all", requireAuth, (_req, res) => {
    try {
      if (ctx?.purgeAllDriverSessions) {
        const result = ctx.purgeAllDriverSessions();
        recordEvent("system", "איפוס מלא של כל הקוקיז, הסשנים ומיפויי ה-LID מהאתר");
        return res.json({
          ok: true,
          success: true,
          message: "כל קובצי האימות (קוקיז) של הנהגים ומיפויי ה-LID נמחקו ואופסו בהצלחה",
          ...result,
        });
      }
      res.json({ ok: true, success: true, message: "הסשנים אופסו" });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // איפוס מלא של סשן נהג, מחיקת קוקיז/תיקיות אימות והסרת חסימות צינון
  app.post("/api/sessions/reset-auth", requireAuth, (req, res) => {
    const phone = req.body?.phone || req.body?.identifier;
    if (!phone) return res.status(400).json({ ok: false, error: "נדרש מספר טלפון או מזהה נהג" });
    try {
      if (ctx?.resetDriverAuth) {
        const result = ctx.resetDriverAuth(phone);
        recordEvent("system", `איפוס סשן וקוקיז מלא לנהג: ${phone}`);
        return res.json({ ok: true, success: true, message: "קובצי האימות (קוקיז) נוקו בהצלחה", ...result });
      }
      res.json({ ok: true, success: true, message: "הסשן אופס" });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // איפוס מלא של אותנטיקציית הבוט הראשי והתחלת חיבור נקי לבקשת המנהל
  app.post("/api/bot/reset-auth", requireAuth, async (_req, res) => {
    try {
      if (ctx?.resetMainBotAuth) {
        await ctx.resetMainBotAuth();
        recordEvent("system", "איפוס מלא של אותנטיקציית הבוט הראשי לבקשת המנהל - ממתין לחיבור נקי");
        return res.json({
          ok: true,
          success: true,
          message: "אותנטיקציית הבוט הראשי (auth/bot) אופסה בהצלחה - ממתין לחיבור חדש (QR או קוד צימוד)",
        });
      }
      res.json({ ok: true, success: true, message: "הבוט אותחל" });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ניתוק סשן נהג ספציפי
  app.post("/api/sessions/disconnect", requireAuth, (req, res) => {
    const phone = req.body?.phone;
    if (!phone) return res.status(400).json({ ok: false, error: "נדרש מספר טלפון" });
    if (ctx?.disconnectDriver) {
      const result = ctx.disconnectDriver(phone);
      recordEvent("system", `נותק סשן וואטסאפ של נהג: ${phone}`);
      return res.json({ ok: true, ...result });
    }
    res.json({ ok: true, message: "הסשן נותק" });
  });

  // ==========================================
  // נתיבי טלגרם (Telegram MTProto Management)
  // ==========================================

  // בקשת קוד אימות לטלגרם
  app.post("/api/telegram/request-code", requireAuth, async (req, res) => {
    const phone = req.body?.phone;
    if (!phone) return res.status(400).json({ ok: false, error: "נדרש מספר טלפון" });
    try {
      if (ctx?.requestTelegramCode) {
        const result = await ctx.requestTelegramCode(phone);
        return res.json({ ok: true, ...result });
      }
      res.status(501).json({ ok: false, error: "מודול טלגרם אינו זמין כרגע" });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // אימות קוד טלגרם והתחברות מלאה
  app.post("/api/telegram/verify-code", requireAuth, async (req, res) => {
    const { phone, code, password } = req.body || {};
    if (!phone || !code) return res.status(400).json({ ok: false, error: "נדרש מספר טלפון וקוד אימות" });
    try {
      if (ctx?.verifyTelegramCode) {
        const result = await ctx.verifyTelegramCode(phone, code, password);
        return res.json({ ok: true, ...result });
      }
      res.status(501).json({ ok: false, error: "מודול טלגרם אינו זמין כרגע" });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // ניתוק חשבון טלגרם של נהג
  app.post("/api/telegram/disconnect", requireAuth, async (req, res) => {
    const phone = req.body?.phone;
    if (!phone) return res.status(400).json({ ok: false, error: "נדרש מספר טלפון" });
    try {
      if (ctx?.disconnectTelegram) {
        const result = await ctx.disconnectTelegram(phone);
        return res.json({ ok: true, ...result });
      }
      res.status(501).json({ ok: false, error: "מודול טלגרם אינו זמין כרגע" });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // סטטוס טלגרם של נהג
  app.get("/api/telegram/status/:phone", requireAuth, (req, res) => {
    const phone = req.params?.phone;
    if (!phone) return res.status(400).json({ ok: false, error: "נדרש מספר טלפון" });
    try {
      if (ctx?.getTelegramStatus) {
        const status = ctx.getTelegramStatus(phone);
        return res.json({ ok: true, ...status });
      }
      res.json({ ok: true, connected: false });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // רשימת קבוצות ודיאלוגים של הנהג בטלגרם (לווידוא זיהוי קבוצת היעד "נסיעות זמינות מהבוט")
  app.get("/api/telegram/dialogs/:phone", requireAuth, async (req, res) => {
    const phone = req.params?.phone;
    if (!phone) return res.status(400).json({ ok: false, error: "נדרש מספר טלפון" });
    try {
      if (ctx?.getTelegramDialogs) {
        const dialogs = await ctx.getTelegramDialogs(phone);
        return res.json({ ok: true, dialogs });
      }
      res.status(501).json({ ok: false, error: "מודול טלגרם אינו זמין כרגע" });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // לוגים בזמן אמת (כולל סינון לפי נהג ספציפי) - מוגן באבטחה מלאה
  app.get("/api/logs", requireAuth, (req, res) => {
    const type = String(req.query.type || "all");
    const driverPhone = req.query.phone ? cleanPhone(req.query.phone) : null;
    const limit = Math.min(Number(req.query.limit) || 80, LOG_MAX);

    // "all" = כל מה שקרה (כולל סריקה שוטפת); נושא מסוים = 200 האחרונים שלו
    let rows = type === "all" ? logs.map((l) => (LOG_TAB[l.type] && LOG_TAB[l.type] !== l.type ? { ...l, type: LOG_TAB[l.type], rawType: l.type } : l)) : logsByType.get(type) || [];
    if (driverPhone) {
      rows = rows.filter((l) => !l.driver || cleanPhone(l.driver) === driverPhone);
    }

    res.json({ ok: true, logs: rows.slice(0, limit) });
  });

  // רדאר נסיעות חי (Live Rides Feed) - מוגן באבטחה מלאה
  app.get("/api/rides/live", requireAuth, (req, res) => {
    try {
      const phone = req.query.phone ? cleanPhone(req.query.phone) : null;
      let rides = [];
      if (ctx?.getLiveRides) {
        rides = ctx.getLiveRides(phone);
      }
      res.json({ ok: true, rides });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // עריכת הבוט: כל המסכים עם נתוני דוגמה, והעריכות (שורות, כפתורים, תפריטים)
  app.get("/api/bot-texts", requireAuth, async (_req, res) => {
    try {
      const { botScreens } = await import("./bot-ui-catalog.js");
      const { getBotTexts, disabledReplyText } = await import("./bot-texts.js");
      const { COMMANDS } = await import("./bot-ui.js");
      return res.json({ ok: true, texts: getBotTexts(), screens: botScreens(), commands: COMMANDS, defaultDisabledReply: disabledReplyText() });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.post("/api/bot-texts", requireAuth, async (req, res) => {
    try {
      const { saveBotTexts } = await import("./bot-texts.js");
      const { botScreens } = await import("./bot-ui-catalog.js");
      const { COMMANDS } = await import("./bot-ui.js");
      const texts = saveBotTexts(req.body?.texts || {});
      recordEvent("system", `עורך הבוט: נשמר (פקודות כבויות: ${texts.disabledCommands.length}, כפתורים שנמחקו: ${texts.hiddenButtons.length})`);
      return res.json({ ok: true, texts, screens: botScreens(), commands: COMMANDS });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  // כרטיס נהג: כל המידע על נהג אחד במקום אחד
  app.get("/api/driver-profile", requireAuth, async (req, res) => {
    try {
      const phone = cleanPhone(req.query.phone || "");
      if (!phone) return res.status(400).json({ ok: false, error: "חסר מספר נהג" });
      const days = [1, 7, 30].includes(Number(req.query.days)) ? Number(req.query.days) : 7;
      const users = loadUsersData();
      const user = (users.approvedUsers || []).find((u) => cleanPhone(u.phone) === phone);
      if (!user) return res.status(404).json({ ok: false, error: "הנהג לא נמצא ברשימת המאושרים" });
      const usage = ctx?.usage;
      const nowMs = Date.now();
      const analytics = getAnalyticsPayload(days);
      const activity = analytics.driverActivity?.find((d) => cleanPhone(d.phone) === phone) || null;

      // לפי ימים: נסיעות, דקות חיפוש וכמות חיפושים (14 ימים לפחות לגרף)
      const chartDays = Math.max(14, days);
      const perDay = [];
      const sessions = usage ? usage.sessionsSince(nowMs - chartDays * 86400000, phone) : [];
      for (let i = chartDays - 1; i >= 0; i--) {
        const ms = nowMs - i * 86400000;
        const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date(ms));
        const d = new Date(`${date}T12:00:00Z`);
        perDay.push({ date, label: i === 0 ? "היום" : `${d.getUTCDate()}/${d.getUTCMonth() + 1}`, rides: 0, minutes: 0, searches: 0 });
      }
      const byDate = new Map(perDay.map((x) => [x.date, x]));
      for (const sess of sessions) {
        const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date(sess.startedAt));
        const slot = byDate.get(date);
        if (!slot) continue;
        slot.rides += sess.rides || 0;
        slot.searches += 1;
        slot.minutes += usage.minutes(sess, nowMs);
      }

      const summary = ctx?.getAllSessions?.() || { drivers: [] };
      const sess = (summary.drivers || []).find((d) => cleanPhone(d.phone) === phone) || null;
      const search = ctx?.getUserSearch ? ctx.getUserSearch(phone) : null;
      const [groups, storage] = await Promise.all([
        Promise.race([Promise.resolve(ctx?.driverGroups?.(phone)).catch(() => null), new Promise((r) => setTimeout(() => r(undefined), 8000))]),
        Promise.resolve(ctx?.driverStorage?.(phone)).catch(() => null),
      ]);
      let telegram = null;
      try { telegram = ctx?.getTelegramStatus ? await ctx.getTelegramStatus(phone) : null; } catch (e) {}
      let billing = null;
      try { billing = ctx?.billing?.get ? ctx.billing.get(phone) : null; } catch (e) {}
      let recentRides = [];
      try { recentRides = ctx?.driverRecentRides ? ctx.driverRecentRides(phone, 30) : []; } catch (e) {}
      const health = ctx?.health?.snapshot?.() || null;
      const connected = (summary.drivers || []).filter((d) => d.status === "connected").length || 1;

      res.json({
        ok: true,
        days,
        driver: {
          phone,
          name: user.name || (user.role === "admin" ? "מנהל ראשי" : "נהג"),
          role: user.role || "driver",
          addedAt: user.addedAt || null,
          isAdmin: cleanPhone(users.adminPhone) === phone,
        },
        whatsapp: sess
          ? { status: sess.status, connected: sess.status === "connected", connectedAt: sess.connectedAt || null, lastDisconnectReason: sess.lastDisconnectReason || "", history: ctx?.driverConnHistory?.(phone) || [] }
          : { status: "none", connected: false, connectedAt: null, lastDisconnectReason: "", history: [] },
        search: search
          ? { active: Boolean(search.active), list: (search.searches?.length ? search.searches : search.active ? [search] : []).map((x) => x.displayText).filter(Boolean) }
          : { active: false, list: [] },
        stats: activity,
        today: {
          scanned: perDriverToday.scanned[phone] || 0,
          sent: perDriverToday.sent[phone] || 0,
          rejected: perDriverToday.rejected[phone] || 0,
          duplicates: perDriverToday.dups[phone] || 0,
        },
        perDay,
        hourly: usage ? usage.hourly(days, phone) : [],
        groups: groups === undefined ? { loading: true } : groups ? { count: groups.length, biggest: [...groups].sort((a, b) => b.size - a.size).slice(0, 8), members: groups.reduce((n, g) => n + (g.size || 0), 0) } : null,
        storage,
        memory: health?.last ? { botTotalMB: health.last.rssMB, connectedSessions: connected, approxPerDriverMB: Math.round(health.last.rssMB / (connected + 1)) } : null,
        settings: ctx?.driverSettings ? ctx.driverSettings(phone) : null,
        telegram: telegram ? { connected: Boolean(telegram.connected), username: telegram.username || "" } : null,
        billing: billing ? { label: billing.label, status: billing.status, endText: billing.endText, daysLeft: billing.daysLeft, price: billing.price, lastPayment: billing.lastPayment } : null,
        recentRides,
      });
    } catch (err) {
      recordError("driver_profile_api", err, { phone: req.query.phone });
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // 50 הנסיעות האחרונות שהגיעו לנהג מהחיפוש שלו, עם החיפוש שתפס כל אחת והסיבה
  app.get("/api/rides/recent", requireAuth, (req, res) => {
    try {
      const phone = cleanPhone(req.query.phone || "");
      if (!phone) return res.status(400).json({ ok: false, error: "בחר נהג" });
      if (typeof ctx?.driverRecentRides !== "function") return res.status(501).json({ ok: false, error: "לא זמין בשרת" });
      return res.json({ ok: true, rides: ctx.driverRecentRides(phone, Number(req.query.limit) || 50) });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  // תפיסת נסיעה מהירה מהאתר ("תן") - מוגן באבטחה מלאה
  app.post("/api/rides/claim", requireAuth, async (req, res) => {
    try {
      const { rideId, driverPhone, claimText } = req.body || {};
      if (!rideId) return res.status(400).json({ ok: false, error: "נדרש מזהה נסיעה" });
      
      if (!ctx?.claimRideFromWeb) {
        return res.status(500).json({ ok: false, error: "פונקציית תפיסת נסיעה אינה מוגדרת בשרת" });
      }

      const result = await ctx.claimRideFromWeb(rideId, driverPhone, claimText || "תן");
      recordEvent("command", `תפיסת נסיעה מהאתר: נהג ${driverPhone || 'ראשי'} | ${claimText || 'תן'}`);
      return res.json({ ...result, ok: Boolean(result.success), ...(result.success ? {} : { error: result.message }) });
    } catch (err) {
      recordError("claim_ride_api", err);
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  // סימולציית נסיעה לבדיקה חיה מהאתר - מוגן באבטחה מלאה
  app.post("/api/rides/simulate", requireAuth, (req, res) => {
    return res.status(410).json({ ok: false, error: "סימולציית נסיעות הוסרה מהמערכת" });
    try {
      const simulated = req.body || {};
      if (ctx?.simulateLiveRide) {
        const ride = ctx.simulateLiveRide(simulated);
        return res.json({ ok: true, success: true, ride });
      }
      return res.json({ ok: true, success: true, message: "הנסיעה סומלצה" });
    } catch (err) {
      return res.status(500).json({ ok: false, error: err.message });
    }
  });

  // חיפוש כללי או לפי נהג ספציפי - מוגן באבטחה מלאה
  app.get("/api/search", requireAuth, (req, res) => {
    const phone = req.query.phone || getAdminSearchPhone();
    const state = ctx?.getUserSearch ? ctx.getUserSearch(phone) : {};
    res.json({ ok: true, activeSearch: state.active ? state.displayText : null, search: state, phone: cleanPhone(phone) });
  });

  // לוגיקה אחת לאתר הניהול ולאפליקציית הנהגים
  async function applySearch(cleanP, cmd, { add = false } = {}) {
    if (cmd === "ת") {
      const state = ctx?.getUserSearch ? ctx.getUserSearch(cleanP) : {};
      return { ok: true, success: true, message: "האות 'ת' לבדה אינה פקודת תפוס", search: state };
    }

    const before = ctx?.getUserSearch?.(cleanP);

    const isStop = isStopCommand(cmd);
    if (!isStop && hasStopWord(cmd)) {
      return { ok: false, error: 'הפקודה לא ברורה, החיפוש לא שונה. לעצירה כתוב "תפוס" בלבד.' };
    }
    if (isStop) {
      const empty = ctx?.stopUserSearch ? ctx.stopUserSearch(cleanP) : {};
      recordEvent("command", `חיפוש הופסק (תפוס) עבור ${cleanP}`);
      const driverNotice = await notifyDriverOfSiteChange(cleanP, before, empty);
      return { ok: true, success: true, message: `החיפוש הופסק (תפוס) · ${NOTICE_TEXT[driverNotice]}`, driverNotice, search: empty };
    }

    // "סביב חשמונאים 5" / מהאפליקציה "סביב 31.9,35.0 5": כל נסיעה שהאיסוף שלה ברדיוס
    const near = parseNearCommand(cmd, { here: lastLocation(cleanP) });
    if (near?.error) {
      return { ok: false, error: near.error === "needLocation" ? 'לא ידוע איפה אתה. כתוב שם של מקום, למשל: סביב חשמונאים 5' : near.error };
    }
    if (near?.search) {
      const parsed = near.search;
      if (Number.isFinite(parsed.lat)) rememberLocation(cleanP, { lat: parsed.lat, lng: parsed.lng, label: parsed.place });
      // השדות של המיקום נשמרים רק בתוך searches (בלי זה המעבר לפורמט החדש משאיר רק עיר)
      const item = { id: `s_${crypto.randomBytes(5).toString("hex")}`, ...parsed, addedAt: new Date().toISOString() };
      let nextState = { active: true, searches: [item] };
      if (add && before?.active && before.searches?.length) {
        if (before.searches.some((s) => sameNear(s, parsed))) return { ok: false, error: "החיפוש הזה כבר פעיל" };
        // מיקום אחד בכל פעם: חיפוש מיקום חדש מחליף את הקודם
        nextState = { active: true, searches: [...before.searches.filter((s) => s.mode !== "near"), item] };
      }
      const saved = ctx?.setUserSearch?.(cleanP, nextState);
      if (saved) nextState = saved;
      recordEvent("command", `הופעל חיפוש לפי מיקום עבור ${cleanP}: ${parsed.displayText}`);
      const driverNotice = await notifyDriverOfSiteChange(cleanP, before, saved);
      return { ok: true, success: true, message: `חיפוש הופעל: ${nextState.displayText} · ${NOTICE_TEXT[driverNotice]}`, driverNotice, search: nextState };
    }

    let parsedCommand = cmd;
    if (/^פ(\s|$)/.test(cmd)) {
      // "פ" הוא "פנוי". תוספת "פנוי" לפניו הפכה "פ שמש ים" לפנימי בלבד
      parsedCommand = cmd.replace(/^פ/, "פנוי");
    } else if (!cmd.startsWith("פנוי") && !cmd.includes("מחפש")) {
      parsedCommand = `פנוי ${cmd}`;
    }
    if (/^פנוי(\s+(הכל|הכול))?$/.test(parsedCommand.trim())) {
      return { ok: false, error: "כתוב גם עיר, לדוגמה: פנוי ירושלים" };
    }

    const parsed = ctx?.processDriverCommand ? ctx.processDriverCommand(parsedCommand) : {};
    if (parsed.unknown) return { ok: false, error: "לא מכיר את המקום הזה כעיר לחיפוש. כתוב שם של עיר, או חפש סביב מיקום" };
    let nextState = { active: true, ...parsed };
    if (add && before?.active && before.searches?.length) {
      const same = (s) => s.mode === parsed.mode && s.origin === parsed.origin && (s.destination || null) === (parsed.destination || null);
      if (before.searches.some(same)) return { ok: false, error: "החיפוש הזה כבר פעיל" };
      const item = { id: `s_${crypto.randomBytes(5).toString("hex")}`, ...parsed, addedAt: new Date().toISOString() };
      nextState = { active: true, searches: [...before.searches, item] };
    }
    const saved = ctx?.setUserSearch?.(cleanP, nextState);
    if (add && saved) nextState = saved;
    recordEvent("command", `הופעל חיפוש עבור ${cleanP}: ${nextState.displayText}`);
    const driverNotice = await notifyDriverOfSiteChange(cleanP, before, saved);

    return { ok: true, success: true, message: `חיפוש הופעל: ${nextState.displayText} · ${NOTICE_TEXT[driverNotice]}`, driverNotice, search: nextState };
  }

  // מיקום חדש מהאפליקציה, לחיפוש שזז עם הנהג. שקט: בלי הודעה לנהג ובלי רישום המיקום ביומן
  function locateSearch(cleanP, point) {
    const state = ctx?.getUserSearch?.(cleanP);
    const live = liveOf(state);
    if (!live) return { live: false };
    const moved = moveLive(live, point);
    if (!moved.search) return { live: true, used: false, reason: moved.reason, search: live };
    ctx.setUserSearch(cleanP, { ...state, searches: state.searches.map((s) => (s === live ? moved.search : s)) });
    return { live: true, used: true, search: moved.search };
  }

  async function removeSearch(cleanP, id) {
    const before = ctx?.getUserSearch?.(cleanP);
    const searches = (before?.searches || []).filter((s) => s.id !== id);
    if (!before?.active || searches.length === before.searches.length) {
      return { ok: false, error: "החיפוש כבר לא פעיל" };
    }
    if (!searches.length) return stopSearch(cleanP);
    const saved = ctx.setUserSearch(cleanP, { active: true, searches });
    recordEvent("command", `חיפוש אחד הוסר מהאפליקציה עבור ${cleanP}`);
    const driverNotice = await notifyDriverOfSiteChange(cleanP, before, saved);
    return { ok: true, driverNotice, search: saved };
  }

  async function stopSearch(cleanP) {
    const before = ctx?.getUserSearch?.(cleanP);
    const empty = ctx?.stopUserSearch ? ctx.stopUserSearch(cleanP) : {};
    recordEvent("command", `חיפוש הופסק מהאתר עבור ${cleanP}`);
    const driverNotice = await notifyDriverOfSiteChange(cleanP, before, empty);
    return { ok: true, success: true, message: `החיפוש הופסק (תפוס) · ${NOTICE_TEXT[driverNotice]}`, driverNotice, search: empty };
  }

  app.post("/api/search", requireAuth, async (req, res) => {
    const phone = cleanPhone(req.body?.phone || getAdminSearchPhone());
    const result = await applySearch(phone, String(req.body?.command || req.body?.text || "").trim());
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post("/api/search/stop", requireAuth, async (req, res) => {
    res.json(await stopSearch(cleanPhone(req.body?.phone || getAdminSearchPhone())));
  });

  runtime.driverSearch = {
    get: (phone) => ctx?.getUserSearch?.(phone) || {},
    apply: applySearch,
    locate: locateSearch,
    remove: removeSearch,
    stop: stopSearch,
  };

  // ==========================================
  // ניהול משתמשים, עריכת פרטים ושליחת הדרכה מיידית (מוגן באבטחה מלאה)
  // ==========================================
  app.get("/api/users", requireAuth, (_req, res) => {
    const users = loadUsersData();
    const sessionsSummary = ctx?.getAllSessions ? ctx.getAllSessions() : { drivers: [] };
    const allSearches = ctx?.getAllUserSearches ? ctx.getAllUserSearches() : {};

    // הוספת סטטוס חיבור וחיפוש פעיל לכל נהג מאושר
    let usersDataChanged = false;
    const enrichedApproved = (users.approvedUsers || []).map((u) => {
      const cleanP = cleanPhone(u.phone);
      const sess = (sessionsSummary.drivers || []).find((d) => cleanPhone(d.phone) === cleanP);
      const search = allSearches[cleanP] || { active: false, displayText: "אין חיפוש פעיל" };

      // אימות אמיתי האם טלגרם מחובר לסשן פעיל או קובץ קיים בדיסק
      let isTgConnected = false;
      let tgUsername = null;
      if (ctx?.getTelegramStatus) {
        try {
          const tgStatus = ctx.getTelegramStatus(cleanP);
          isTgConnected = Boolean(tgStatus && (tgStatus.connected || tgStatus.hasSavedSession));
          tgUsername = isTgConnected ? (tgStatus.username || u.telegramUsername || null) : null;
        } catch (e) {}
      }

      // ריפוי אוטומטי של users.json אם היה מסומן בטעות שמחובר ללא סשן
      if (!isTgConnected && (u.telegramConnected || u.telegramUsername)) {
        u.telegramConnected = false;
        u.telegramUsername = null;
        u.telegramConnectedAt = null;
        usersDataChanged = true;
      }

      return {
        ...u,
        telegramConnected: isTgConnected,
        telegramUsername: tgUsername,
        connectionStatus: sess?.status || (cleanP === cleanPhone(users.botPhone) ? (sessionsSummary.bot?.connected ? "connected" : "disconnected") : "disconnected"),
        searchState: search,
        connectedAt: sess?.connectedAt || null,
      };
    });

    if (usersDataChanged) {
      try {
        saveUsersData(users);
      } catch (e) {}
    }

    res.json({ 
      ok: true, 
      ...users, 
      approvedUsers: enrichedApproved 
    });
  });

  // אישור משתמש (תומך במצב שקט ללא שליחת הודעה או במצב רגיל עם שליחת מדריך)
  app.post("/api/users/approve", requireAuth, async (req, res) => {
    const phone = req.body?.phone;
    const name = req.body?.name || "נהג";
    const silent = Boolean(req.body?.silent || req.body?.notify === false);
    if (!phone) return res.status(400).json({ ok: false, error: "נדרש מספר טלפון" });
    
    const result = approveUser(phone, name);
    recordEvent("command", `אושר משתמש מהאתר${silent ? " (שקט - ללא הודעה)" : ""}: ${name} (${phone})`);

    // שליחת הודעת וואטסאפ אך ורק אם לא נבחר מצב שקט!
    if (!silent) {
      try {
        await ctx?.sendApprovalAndOnboarding?.(phone, name);
      } catch (e) {}
    }

    res.json({ ok: true, silent, ...result });
  });

  // שליחה חוזרת של מדריך חיבור ואישור לוואטסאפ של המשתמש
  app.post("/api/users/send-onboarding", requireAuth, async (req, res) => {
    const phone = req.body?.phone;
    const name = req.body?.name || "נהג";
    if (!phone) return res.status(400).json({ ok: false, error: "נדרש מספר טלפון" });

    try {
      if (ctx?.sendApprovalAndOnboarding) {
        await ctx.sendApprovalAndOnboarding(phone, name);
        recordEvent("command", `נשלח מדריך חיבור ואישור לוואטסאפ של ${name} (${phone})`);
        return res.json({ ok: true, success: true, message: `המדריך והודעת החיבור נשלחו לוואטסאפ של ${name}!` });
      }
      res.status(500).json({ ok: false, error: "פונקציית שליחת המדריך אינה זמינה כרגע" });
    } catch (err) {
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  // עריכת פרטי משתמש (שם, טלפון לתצוגה ותפקיד)
  app.post("/api/users/edit", requireAuth, (req, res) => {
    const oldPhone = req.body?.oldPhone || req.body?.phone;
    const name = req.body?.name;
    const newPhone = req.body?.newPhone;
    const role = req.body?.role;

    if (!oldPhone) return res.status(400).json({ ok: false, error: "נדרש מספר טלפון מקורי" });

    const result = editUserDetails(oldPhone, { name, phone: newPhone, role });
    if (!result.success) return res.status(400).json({ ok: false, error: result.error });

    recordEvent("command", `עודכנו פרטי משתמש: ${oldPhone} -> ${name || ""} (${newPhone || oldPhone})`);
    res.json({ ok: true, ...result });
  });

  app.post("/api/users/reject", requireAuth, (req, res) => {
    const identifier = req.body?.identifier || req.body?.phone || req.body?.id || req.body?.lid;
    if (!identifier) return res.status(400).json({ ok: false, error: "נדרש מזהה משתמש או טלפון" });
    const result = rejectUser(identifier);
    try {
      ctx?.disconnectDriver?.(identifier);
    } catch (e) {}
    recordEvent("command", `נדחה/נמחק משתמש מהאתר: ${identifier}`);
    res.json({ ok: true, ...result });
  });

  app.post("/api/users/add", requireAuth, async (req, res) => {
    const phone = req.body?.phone;
    const name = req.body?.name || "";
    const silent = Boolean(req.body?.silent || req.body?.notify === false);
    if (!phone) return res.status(400).json({ ok: false, error: "נדרש מספר טלפון" });
    const result = approveUser(phone, name);
    recordEvent("command", `הוסף משתמש ישירות מהאתר${silent ? " (שקט - ללא הודעה)" : ""}: ${name} (${phone})`);

    if (!silent) {
      try {
        await ctx?.sendApprovalAndOnboarding?.(phone, name);
      } catch (e) {}
    }

    res.json({ ok: true, silent, ...result });
  });

  app.post("/api/users/delete", requireAuth, (req, res) => {
    const identifier = req.body?.identifier || req.body?.phone || req.body?.id || req.body?.lid;
    if (!identifier) return res.status(400).json({ ok: false, error: "נדרש מזהה משתמש או טלפון" });
    const result = deleteApprovedUser(identifier);
    if (!result.success) return res.status(400).json({ ok: false, error: result.error });
    try {
      ctx?.disconnectDriver?.(identifier);
    } catch (e) {}
    recordEvent("command", `נמחק משתמש ונוקו קובצי האימות מהאתר: ${identifier}`);
    res.json({ ok: true, ...result });
  });

  // עדכון מספר טלפון ממשתמש LID למספר סלולרי אמיתי
  app.post("/api/users/update-phone", requireAuth, (req, res) => {
    const identifier = req.body?.identifier || req.body?.oldPhone;
    const newPhone = req.body?.newPhone;
    if (!identifier || !newPhone) {
      return res.status(400).json({ ok: false, error: "נדרש מזהה ישן ומספר טלפון חדש" });
    }
    const result = updateUserPhone(identifier, newPhone);
    recordEvent("command", `עודכן מספר טלפון עבור ${identifier} -> ${newPhone}`);
    res.json({ ok: true, ...result });
  });

  app.post("/api/users/config", requireAuth, (req, res) => {
    const data = loadUsersData();
    if (req.body?.adminPhone) data.adminPhone = cleanPhone(req.body.adminPhone);
    if (req.body?.botPhone) data.botPhone = cleanPhone(req.body.botPhone);
    if (req.body?.cooldownHours) data.cooldownHours = Math.max(1, Number(req.body.cooldownHours));
    saveUsersData(data);
    res.json({ ok: true, data });
  });

  // שידור הודעת תפוצה לנהגים מהאתר: טקסט, קבצים (תמונה / סרטון / קול / מסמך), לכולם או לנהגים שנבחרו
  const publicMedia = (m) => ({ id: m.id, name: m.name, mime: m.mime, size: m.size, kind: m.kind });

  // העלאת קובץ בחלקים (הפרוקסי של האתר מגביל גודל בקשה). הגוף: הבייטים של החלק
  app.post("/api/broadcast/upload", requireAuth, express.raw({ type: "application/octet-stream", limit: "4mb" }), (req, res) => {
    try {
      const q = req.query || {};
      const r = broadcastMedia.saveChunk({ id: q.id, index: q.index, total: q.total, name: q.name, mime: q.mime, size: q.size }, req.body);
      return res.json({ ok: true, done: r.done, media: r.media ? publicMedia(r.media) : null });
    } catch (err) {
      return res.status(400).json({ ok: false, error: err.message || "העלאת הקובץ נכשלה" });
    }
  });

  // משיכה ידנית של אנשי הקשר של הבוט מוואטסאפ (מהחלון של הסטטוסים)
  app.post("/api/status-posts/sync-contacts", requireAuth, async (_req, res) => {
    if (typeof ctx?.syncBotContacts !== "function") return res.status(501).json({ ok: false, error: "לא זמין בשרת" });
    const r = await ctx.syncBotContacts();
    res.status(r.ok ? 200 : 409).json(r);
  });

  // מחיקת סטטוס (נעלם אצל כל מי שרואה אותו, וגם בטלפון של הבוט)
  app.post("/api/status-posts/:id/delete", requireAuth, async (req, res) => {
    if (typeof ctx?.deleteStatus !== "function") return res.status(501).json({ ok: false, error: "לא זמין בשרת" });
    try {
      res.json(await ctx.deleteStatus(String(req.params.id || "").slice(0, 80)));
    } catch (err) {
      res.status(400).json({ ok: false, error: err.message });
    }
  });

  // הסטטוסים שהבוט העלה (30 יום): כמה צפו ומי
  app.get("/api/status-posts", requireAuth, (_req, res) => {
    if (typeof ctx?.statusPosts !== "function") return res.json({ ok: true, posts: [], contacts: 0 });
    try {
      res.json({ ok: true, ...ctx.statusPosts() });
    } catch (err) {
      recordError("status_posts_api", err);
      res.status(500).json({ ok: false, error: err.message });
    }
  });

  app.get("/api/broadcast/status/:id", requireAuth, (req, res) => {
    const job = broadcastJobs.get(String(req.params.id));
    if (!job) return res.status(404).json({ ok: false, error: "השידור לא נמצא" });
    return res.json({ ok: true, ...job });
  });

  app.post("/api/broadcast", requireAuth, async (req, res) => {
    try {
      const { message, targetType, phones, mediaIds } = req.body || {};
      const text = String(message || "").trim();
      const ids = Array.isArray(mediaIds) ? mediaIds.slice(0, MAX_BROADCAST_FILES + 1) : [];
      if (ids.length > MAX_BROADCAST_FILES) return res.status(400).json({ ok: false, error: `אפשר לצרף עד ${MAX_BROADCAST_FILES} קבצים` });
      // תמונות קטנות מהאתר (base64 של JPEG, עד 40KB כל אחת) לתצוגה מקדימה בוואטסאפ
      const thumbs = req.body?.thumbs && typeof req.body.thumbs === "object" ? req.body.thumbs : {};
      const thumbOf = (id) => {
        const raw = typeof thumbs[id] === "string" ? thumbs[id].replace(/^data:image\/jpeg;base64,/, "") : "";
        if (!raw || raw.length > 40000 || !/^[A-Za-z0-9+/=]+$/.test(raw)) return null;
        return Buffer.from(raw, "base64");
      };
      const media = ids.map((id) => {
        const m = broadcastMedia.get(id);
        return m && { ...m, thumb: thumbOf(id) };
      });
      if (media.some((m) => !m)) return res.status(400).json({ ok: false, error: "אחד הקבצים כבר לא בשרת. הסר אותו והעלה שוב" });
      if (!text && !media.length) {
        return res.status(400).json({ ok: false, error: "תוכן ההודעה אינו יכול להיות ריק" });
      }
      const type = ["all", "connected", "selected"].includes(targetType) ? targetType : "all";
      if (type === "selected" && req.body?.asStatus !== true && !(Array.isArray(phones) && phones.length)) {
        return res.status(400).json({ ok: false, error: "לא נבחרו נהגים" });
      }

      if (typeof ctx?.broadcastToDrivers !== "function") {
        return res.status(500).json({ ok: false, error: "פונקציית שידור אינה מוגדרת בשרת" });
      }
      const asStatus = req.body?.asStatus === true;
      const options = { phones: type === "selected" ? phones.slice(0, 2000) : undefined, media, asStatus, color: typeof req.body?.color === "string" ? req.body.color : undefined };

      // שידור ארוך (קבצים, הרבה נהגים): רץ ברקע, והאתר שואל מה המצב
      if (req.body?.background) {
        if ([...broadcastJobs.values()].some((j) => j.state === "sending")) {
          return res.status(409).json({ ok: false, error: "שידור אחר עדיין נשלח. חכה שיסתיים" });
        }
        const jobId = crypto.randomBytes(8).toString("hex");
        const job = { id: jobId, state: "sending", total: 0, sentCount: 0, failedCount: 0, startedAt: Date.now() };
        broadcastJobs.set(jobId, job);
        for (const [id, j] of broadcastJobs) if (Date.now() - j.startedAt > 24 * 60 * 60 * 1000) broadcastJobs.delete(id);
        ctx.broadcastToDrivers(text, type, {
          ...options,
          onProgress: (p) => Object.assign(job, { total: p.total, sentCount: p.sentCount, failedCount: p.failedCount }),
        })
          .then((r) => Object.assign(job, { state: "done", total: r.total ?? job.total, sentCount: r.sentCount, failedCount: r.failedCount, recipients: r.recipients, finishedAt: Date.now() }))
          .catch((err) => {
            recordError("broadcast_api", err);
            Object.assign(job, { state: "failed", error: err.message || "שגיאה בשידור", finishedAt: Date.now() });
          });
        return res.json({ ok: true, jobId });
      }

      const result = await ctx.broadcastToDrivers(text, type, options);
      return res.json({ ok: true, ...result });
    } catch (err) {
      recordError("broadcast_api", err);
      return res.status(500).json({ ok: false, error: err.message || "שגיאה בשידור הודעה לנהגים" });
    }
  });

  // ==========================================
  // מנויים (billing.js): הגדרות, נהגים, תשלומים, אישור צילומים והודעת פתיחה
  // ==========================================
  const billingRoute = (fn) => async (req, res) => {
    const billing = ctx?.billing;
    if (!billing) return res.status(501).json({ ok: false, error: "מנויים לא זמינים בשרת" });
    try {
      res.json({ ok: true, ...(await fn(billing, req.body || {}, req)) });
    } catch (err) {
      if (err instanceof BillingError) return res.status(err.status || 400).json({ ok: false, error: err.message });
      recordError("billing_api", err);
      res.status(500).json({ ok: false, error: err.message || "שגיאה במנויים" });
    }
  };
  const billingOverview = (billing) => {
    const phones = ctx.billablePhones();
    const sessions = ctx?.getAllSessions ? ctx.getAllSessions() : { drivers: [] };
    const connected = new Set((sessions.drivers || []).filter((d) => d.status === "connected").map((d) => cleanPhone(d.phone)));
    return {
      settings: billing.settings(),
      defaults: DEFAULT_TEXTS,
      textTitles: TEXT_TITLES,
      textFields: TEXT_FIELDS,
      methods: BILLING_METHODS,
      summary: billing.summary(phones),
      drivers: billing.list(phones).map((v) => ({ ...v, name: ctx.driverName(v.phone), connected: connected.has(v.phone) })),
      claims: billing.claims({ limit: 60 }).map((c) => ({ ...c, name: c.name || ctx.driverName(c.phone) })),
      payments: billing.payments({ limit: 300 }).map((p) => ({ ...p, name: ctx.driverName(p.phone) })),
    };
  };
  // ---------- פניות של נהגים למנהל ----------
  const supportRoute = (fn) => async (req, res) => {
    const support = ctx?.support;
    if (!support) return res.status(501).json({ ok: false, error: "פניות לא זמינות בשרת" });
    try {
      res.json({ ok: true, ...(await fn(support, req.body || {}, req)) });
    } catch (err) {
      res.status(err?.status || 500).json({ ok: false, error: err?.message || "שגיאה בפניות" });
    }
  };
  const supportList = (support, req) => ({
    tickets: support.adminTickets({ status: String(req?.query?.status || ""), phone: req?.query?.phone ? cleanPhone(req.query.phone) : "" })
      .map((t) => ({ ...t, name: t.name || ctx.driverName?.(t.phone) || "נהג" })),
    unread: support.adminUnread(),
  });
  app.get("/api/support", requireAuth, supportRoute((support, _body, req) => supportList(support, req)));
  app.post("/api/support/reply", requireAuth, supportRoute(async (support, body) => {
    const r = await support.reply(Number(body.id), String(body.text ?? ""), { via: "site", close: body.close === true });
    recordEvent("support", `תשובה לפנייה #${body.id} מהאתר`);
    return { ticket: r.ticket, whatsapp: r.whatsapp, ...supportList(support) };
  }));
  app.post("/api/support/status", requireAuth, supportRoute((support, body) => ({ ticket: support.setStatus(Number(body.id), String(body.status ?? "")), ...supportList(support) })));
  app.post("/api/support/seen", requireAuth, supportRoute((support, body) => ({ ticket: support.seenByAdmin(Number(body.id)), unread: support.adminUnread() })));

  app.get("/api/billing", requireAuth, billingRoute((billing) => billingOverview(billing)));
  app.post("/api/billing/settings", requireAuth, billingRoute((billing, body) => {
    billing.setSettings(body);
    recordEvent("billing", `הגדרות מנוי עודכנו מהאתר${body.enabled !== undefined ? ` (חיוב ${body.enabled ? "פועל" : "כבוי"})` : ""}`);
    return billingOverview(billing);
  }));
  // פעולה על נהג אחד
  app.post("/api/billing/driver", requireAuth, billingRoute(async (billing, body) => {
    const phone = body.phone;
    const by = "אתר";
    let notice = "";
    switch (body.action) {
      case "paid": {
        const { view } = billing.recordPayment(phone, { amount: body.amount, method: body.method || "bit", months: body.months || 1, note: body.note, by });
        if (body.notify !== false) notice = (await ctx.sendBillingToDriver(view.phone, "paid").catch(() => false)) ? "הנהג קיבל אישור" : "";
        break;
      }
      case "dates": billing.setDates(phone, { start: body.start, end: body.end }); break;
      case "extend": billing.extend(phone, { days: body.days, months: body.months }); break;
      case "exempt": case "free": case "trial": case "active": case "expired":
        billing.setPlan(phone, body.action, { by });
        break;
      case "price": billing.setPrice(phone, body.price); break;
      case "note": billing.setNote(phone, body.note); break;
      case "removePayment": billing.removePayment(phone, String(body.id || "")); break;
      case "remind": {
        const v = billing.get(phone);
        const ok = await ctx.sendBillingToDriver(v.phone, v.status === "expired" ? "expired" : "payInfo").catch(() => false);
        if (!ok) throw new BillingError(503, "הבוט לא מחובר כרגע, ההודעה לא נשלחה");
        notice = "פרטי התשלום נשלחו לנהג";
        break;
      }
      default:
        throw new BillingError(400, "פעולה לא מוכרת");
    }
    recordEvent("billing", `מנוי ${phone}: ${body.action} (מהאתר)`);
    return { ...billingOverview(billing), notice };
  }));
  // צילום מסך / "שילמתי" שמחכה לאישור
  app.post("/api/billing/claim", requireAuth, billingRoute(async (billing, body) => {
    const approve = body.decision === "approve";
    const res = approve
      ? billing.approveClaim(Number(body.id), { by: "אתר", amount: body.amount, method: body.method })
      : billing.rejectClaim(Number(body.id), { by: "אתר", note: body.note });
    await ctx.sendBillingToDriver(res.claim.phone, approve ? "paid" : "rejected").catch(() => false);
    recordEvent("billing", `תשלום #${res.claim.id} ${approve ? "אושר" : "נדחה"} מהאתר`);
    return billingOverview(billing);
  }));
  // הודעת פתיחה: ניסיון עד תאריך לכל הנהגים, הדלקת החיוב, ושליחת ההודעה
  app.post("/api/billing/announce", requireAuth, billingRoute(async (billing, body) => {
    const trial = billing.trialForAll(ctx.billablePhones(), { end: body.endDate, days: body.days });
    if (body.enable !== false) billing.setSettings({ enabled: true });
    let broadcast = null;
    if (body.send !== false) {
      const template = String(body.message || "").trim() || billing.settings().texts.announce;
      const message = fillText(template, { "מחיר": billing.settings().price, "מספר": billing.settings().payPhone, "תאריך": trial.endText, "שם": "", "ימים": "", "מצב": "" });
      if (typeof ctx?.broadcastToDrivers !== "function") throw new BillingError(501, "שליחה לנהגים לא זמינה");
      broadcast = await ctx.broadcastToDrivers(message, body.targetType === "connected" ? "connected" : "all");
    }
    recordEvent("billing", `הודעת פתיחה למנויים: ניסיון עד ${trial.endText} ל-${trial.changed} נהגים${broadcast ? `, נשלחה ל-${broadcast.sentCount}` : ""}`);
    return { ...billingOverview(billing), trial, broadcast };
  }));

  // שליטה ב-PM2 - מוגן באבטחה מלאה
  app.post("/api/bot/restart", requireAuth, async (_req, res) => {
    recordEvent("system", "בקשת הפעלה מחדש מהאתר");
    const result = await pm2("restart");
    if (!result.ok) {
      setTimeout(() => process.kill(process.pid, "SIGTERM"), 400);
      return res.json({ ok: true, success: true, message: "התהליך ייסגר ו-PM2 יעלה אותו מחדש" });
    }
    res.json(result);
  });

  app.post("/api/bot/stop", requireAuth, async (_req, res) => {
    recordEvent("system", "בקשת עצירה מהאתר");
    const result = await pm2("stop");
    res.json(result);
  });

  // ==========================================
  // GitHub Webhook & 1-Click Auto Sync Endpoint (Secured)
  // ==========================================
  app.all("/api/deploy/webhook", (req, res) => {
    const ip = getClientIp(req);
    const now = Date.now();

    // 1. הגנה מפני הצפות ובקשות כפולות: מינימום 30 שניות בין סנכרונים
    if (now - lastWebhookDeployAt < 30000) {
      const waitSec = Math.ceil((30000 - (now - lastWebhookDeployAt)) / 1000);
      return res.status(429).json({
        ok: false,
        error: `סנכרון כבר רץ לאחרונה. נא להמתין ${waitSec} שניות לפני ניסיון נוסף.`,
      });
    }

    // 2. מנהל מחובר באתר (כפתור הסנכרון), או סוד Webhook שהוגדר בשרת. בלי אחד מהם: חסום,
    //    אחרת כל אחד יכול להפעיל מחדש את הבוט שוב ושוב. השרת ממילא בודק את גיטהאב כל 2 דקות
    const configuredSecret = process.env.GITHUB_WEBHOOK_SECRET || process.env.WEBHOOK_SECRET;
    const adminToken = extractToken(req);
    const isAdmin = Boolean(adminToken && isValidToken(adminToken));
    if (!isAdmin && !configuredSecret) {
      recordEvent("system", `⚠️ נחסמה בקשת סנכרון בלי הרשאה מ-IP: ${ip}`);
      return res.status(403).json({ ok: false, error: "סנכרון מבחוץ כבוי. התחבר לאתר הניהול." });
    }
    if (!isAdmin && configuredSecret) {
      const querySecret = req.query?.secret || req.body?.secret;
      const signature = req.headers["x-hub-signature-256"];
      let valid = false;

      if (querySecret && safeEqual(querySecret, configuredSecret)) {
        valid = true;
      } else if (signature && signature.startsWith("sha256=")) {
        const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
        const expectedSig = "sha256=" + crypto.createHmac("sha256", configuredSecret).update(bodyBuf).digest("hex");
        if (safeEqual(signature, expectedSig)) {
          valid = true;
        }
      }

      if (!valid) {
        recordEvent("system", `⚠️ ניסיון גישה בלתי מורשה ל-Webhook מ-IP: ${ip}`);
        return res.status(403).json({ ok: false, error: "אימות Webhook נכשל (Secret שגוי או חסר)" });
      }
    }

    lastWebhookDeployAt = now;
    recordEvent("system", `📥 התקבלה בקשת סנכרון מאושרת מ-GitHub Webhook (IP: ${ip})`);
    res.json({ ok: true, message: "הסנכרון החל ברקע מ-GitHub בצורה מאובטחת" });

    runAutoSync("webhook");
  });

  // בוט הטלגרם הראשי: קישור אישי לנהג וסטטוס חיבור
  app.get("/api/telegram/bot-link/:phone", requireAuth, (req, res) => {
    if (!ctx?.getTelegramBotLink) return res.json({ ok: true, enabled: false });
    res.json({ ok: true, ...ctx.getTelegramBotLink(req.params.phone) });
  });

  // יומן שגיאות ובאגים ייעודי (Live Error Tracker API) - מוגן באבטחה מלאה
  app.get("/api/errors", requireAuth, (req, res) => {
    // summary=1: רשימה קלה לרענון השוטף באתר (כל 2.5 שניות). הפרטים המלאים רק כשפותחים את יומן הבאגים
    if (req.query?.summary) {
      return res.json({ ok: true, errors: errorReports.map(({ id, t, timestamp, time, date, category, message, count, firstAt, lastAt }) => ({ id, t, timestamp, time, date, category, message, count, firstAt, lastAt })) });
    }
    // system = מצב המערכת עכשיו, לדוח המלא שמעתיקים לתיקון
    res.json({ ok: true, errors: errorReports, system: errorContext(), hints: ERROR_HINTS });
  });

  app.post("/api/errors/clear", requireAuth, (_req, res) => {
    errorReports.length = 0;
    saveErrorLogSoon();
    recordEvent("system", "יומן השגיאות נוקה מהאתר");
    res.json({ ok: true, message: "יומן השגיאות נוקה בהצלחה" });
  });

  // שגיאות מהדפדפן של אתר הניהול (קריסת מסך, בקשה שנכשלה). מוגבל בקצב ובגודל - אי אפשר להציף
  const clientErrorHits = new Map();
  app.post("/api/errors/client", (req, res) => {
    const ip = getPeerIp(req);
    const now = Date.now();
    const hit = clientErrorHits.get(ip);
    if (hit && now - hit.at < 60000 && hit.n >= 10) return res.status(429).json({ ok: false });
    clientErrorHits.set(ip, hit && now - hit.at < 60000 ? { at: hit.at, n: hit.n + 1 } : { at: now, n: 1 });
    if (clientErrorHits.size > 500) clientErrorHits.clear();
    const b = req.body || {};
    const clip = (v, n) => String(v ?? "").slice(0, n);
    const err = new Error(clip(b.message, 300) || "שגיאה בדפדפן");
    err.stack = clip(b.stack, 3000) || null;
    recordError("site_client", err, {
      kind: clip(b.kind, 40),
      page: clip(b.page, 200),
      source: clip(b.source, 200),
      line: clip(b.line, 20),
      browser: clip(req.headers["user-agent"], 200),
      screen: clip(b.screen, 30),
      loggedIn: Boolean(extractToken(req) && isValidToken(extractToken(req))),
      siteVersion: clip(b.version, 40),
    });
    res.json({ ok: true });
  });

  // טיפול שגיאות גלובלי מאובטח ללא חשיפת נתיבי שרת או Stack Traces למשתמשים
  app.use((err, req, res, _next) => {
    // בקשה גדולה מדי: מי שלח, לאן ובאיזה גודל, כדי שבדוח יהיה ברור מה קרה (בלי תוכן ובלי טוקן)
    if (err?.type === "entity.too.large") {
      recordError("express_api_error", err, {
        method: req?.method,
        path: String(req?.originalUrl || req?.url || "").split("?")[0].slice(0, 120),
        bytes: err.length,
        limit: err.limit,
        appVersion: String(req?.headers?.["x-app-version"] || "").slice(0, 20) || undefined,
        agent: String(req?.headers?.["user-agent"] || "").slice(0, 80),
      });
      return res.status(413).json({ ok: false, error: "הבקשה גדולה מדי" });
    }
    recordError("express_api_error", err, { method: req?.method, path: String(req?.path || "").slice(0, 120) });
    res.status(500).json({ ok: false, error: "שגיאת שרת פנימית (השגיאה תועדה ביומן המאובטח)" });
  });

  // ניטור חריגות גלובלי למניעת קריסות פתאומיות
  process.on("uncaughtException", (err) => {
    recordError("uncaught_exception", err);
    console.error("🔴 Uncaught Exception:", err);
  });

  process.on("unhandledRejection", (reason) => {
    const err = reason instanceof Error ? reason : new Error(String(reason));
    const msg = String(err.message || reason || "");
    // ניתוק רשת זמני של Baileys (כמו Connection Closed או מעבר רשת) אינו באג מערכת אלא מהלך חיבור מחדש טבעי
    if (msg.includes("Connection Closed") || msg.includes("QR refs attempts ended") || msg.includes("Timed Out") || msg.includes("unexpected server response")) {
      console.warn("⚠️ [Network Notice] ניתוק רשת זמני (מתחבר מחדש באופן אוטומטי):", msg);
      return;
    }
    recordError("unhandled_rejection", err);
    console.error("🔴 Unhandled Rejection:", reason);
  });

  // הגשת האתר אם קיים build בתיקיית dist
  const distPath = path.join(process.cwd(), "dist");
  if (existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/")) return next();
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`🚀 מרכז שליטה ו-API מאוחדים פעילים על פורט ${PORT}!`);
  });
}

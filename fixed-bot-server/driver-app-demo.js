// חשבון הדגמה לבודקים של גוגל פליי: כניסה עם מספר וקוד קבועים, ונסיעות לדוגמה.
// זה שרת אפליקציה נפרד בזיכרון ובתיקייה משלו: אין לו גישה לנהגים, לוואטסאפ, לטלגרם או לקבוצות, והוא לא שולח כלום.
// הצ'אטים, ההפצה והפניות עובדים מול סדרן ונהגים מומצאים, כי גוגל דורשים שהבודק יוכל לפתוח את כל האפליקציה.
// כבוי כל עוד אין DEMO_LOGIN_CODE (6 ספרות) ב-.env.
import crypto from "node:crypto";
import path from "node:path";
import { createDriverApp } from "./driver-app.js";
import { CONFIRM_PREFIX } from "./driver-app-secure.js";
import { LIMITS, normalizeMobile } from "./driver-app-auth.js";
import { describeRoute } from "./driver-app-route.js";
import { processDriverCommand } from "./matcher.js";
import { liveOf, moveLive, parseNearCommand } from "./near-search.js";
import { createRidePublisher } from "./ride-publisher.js";
import { createSupport } from "./support-tickets.js";

const SEND_EVERY_MS = 30 * 1000;
const MAX_PER_SEARCH = 12;
const DEMO_LIMITS = { ...LIMITS, resendAfter: 5 * 1000, sendsPerPhoneHour: 60, devicesPerDriver: 20 };
// מזהים מומצאים, בלי מספרי טלפון: כך אין למי להתקשר בטעות
const DISPATCHER = { jid: "900000000000001@lid", name: "סדרן לדוגמה" };
const DRIVERS = [{ jid: "900000000000002@lid", name: "נהג לדוגמה א" }, { jid: "900000000000003@lid", name: "נהג לדוגמה ב" }];
const GROUPS = ["נסיעות לדוגמה", "נסיעות לדוגמה 2", "משלוחים לדוגמה"].map((name, i) => ({ id: `10000000${i}-1@g.us`, name }));
const OFF = { active: false, searches: [], displayText: "אין חיפוש" };

const other = (city) => (city === "ירושלים" ? "בית שמש" : "ירושלים");
const newId = () => `s_${crypto.randomBytes(5).toString("hex")}`;

// נסיעות מומצאות שמתאימות לחיפוש. בלי מספרי טלפון ובלי שמות
function sampleTexts(search) {
  const from = search.origin && search.mode !== "near" ? search.origin : "בית שמש";
  if (search.mode === "internal") return [`${from} פנימי\nמהמרכז לשכונה\n40`, `${from} פנימי מיידי\n35`, `${from} פנימי\nבעוד 20 דקות\n45`];
  if (search.mode === "to") return [`${other(search.destination)} ל${search.destination}\nמיידי\n180`, `${other(search.destination)} ל${search.destination}\nבעוד 20 דקות\n4 נוסעים\n200`];
  const to = search.destination || other(from);
  return [`${from} ל${to}\nמיידי\n170`, `${from} ל${to}\nבעוד 20 דקות\n4 נוסעים\n190`, `${from} ל${to}\nמשלוח, מעטפה\n120`];
}

export function createDemoApp({ phone: rawPhone, code, dir, describeSearch, onError = console.error, sendEveryMs = SEND_EVERY_MS, answerMs = 2000 }) {
  const phone = normalizeMobile(rawPhone);
  if (!phone || !/^\d{6}$/.test(String(code || ""))) return null;

  let state = OFF;
  let timer = null;
  const save = (searches) => {
    state = searches.length ? { active: true, ...searches[0], searches, displayText: searches.map((s) => s.displayText).join(" · ") } : OFF;
    return state;
  };

  // כמו בשימוש אמיתי: נסיעה אחת מיד, והבאות מגיעות אחת אחת כל עוד החיפוש פעיל
  function feed() {
    clearInterval(timer);
    let sent = 0;
    const send = () => {
      if (!state.active || sent >= MAX_PER_SEARCH) return clearInterval(timer);
      const search = state.searches[sent % state.searches.length];
      const texts = sampleTexts(search);
      const ride = app.addRide(phone, { cleanedText: texts[Math.floor(sent / state.searches.length) % texts.length] });
      app.linkAlert(ride, `demo_${crypto.randomBytes(6).toString("hex")}`);
      sent += 1;
    };
    timer = setInterval(send, sendEveryMs);
    timer.unref?.();
    send();
  }

  const search = {
    get: () => state,
    async apply(_phone, command, { add = false } = {}) {
      const near = parseNearCommand(command);
      if (near?.error) return { ok: false, error: near.error === "needLocation" ? "לא ידוע איפה אתה" : near.error };
      const parsed = near?.search || processDriverCommand(command.replace(/^פ(?=\s|$)/, "פנוי"));
      if (parsed.unknown) return { ok: false, error: "לא מכיר את המקום הזה כעיר לחיפוש" };
      const item = { id: newId(), ...parsed, addedAt: new Date().toISOString() };
      save([...(add ? state.searches : []), item]);
      feed();
      return { ok: true, search: state };
    },
    async remove(_phone, id) {
      const left = state.searches.filter((s) => s.id !== id);
      if (left.length === state.searches.length) return { ok: false, error: "החיפוש כבר לא פעיל" };
      return { ok: true, search: save(left) };
    },
    async stop() {
      clearInterval(timer);
      return { ok: true, search: save([]) };
    },
    locate(_phone, point) {
      const live = liveOf(state);
      if (!live) return { live: false };
      const moved = moveLive(live, point);
      if (moved.search) save(state.searches.map((s) => (s === live ? moved.search : s)));
      return { live: true, used: Boolean(moved.search), search: moved.search || live };
    },
  };

  const timers = new Set();
  const later = (fn, ms) => {
    const t = setTimeout(() => {
      timers.delete(t);
      try { fn(); } catch (err) { onError(err); }
    }, ms);
    t.unref?.();
    timers.add(t);
  };
  const messageId = () => `demo_${crypto.randomBytes(6).toString("hex")}`;
  const incoming = (from, text) => app.ingestChats(sock, {
    type: "notify",
    messages: [{ key: { remoteJid: from.jid, id: messageId(), fromMe: false }, pushName: from.name, message: { conversation: text }, messageTimestamp: Math.floor(Date.now() / 1000) }],
  }, phone);

  // במקום וואטסאפ: שום דבר לא יוצא מהשרת. הודעה פרטית מקבלת תשובה לדוגמה, והפצה לקבוצה מקבלת "ת" מנהגים לדוגמה
  const sock = {
    user: { id: `${phone}:1@s.whatsapp.net` },
    async sendMessage(jid, content) {
      const id = messageId();
      const person = [DISPATCHER, ...DRIVERS].find((p) => p.jid === jid);
      if (person && !content?.react) later(() => incoming(person, "קיבלתי, תודה. (תשובה אוטומטית של חשבון ההדגמה)"), answerMs);
      const group = GROUPS.find((g) => g.id === jid);
      if (group) {
        DRIVERS.forEach((d, i) => later(() => publisher.onGroupMessage(phone, {
          message: { extendedTextMessage: { text: "ת", contextInfo: { stanzaId: id } } },
          msgKey: { id: messageId(), participant: d.jid, fromMe: false },
          groupJid: group.id,
          groupName: group.name,
          senderName: d.name,
          text: "ת",
        }), answerMs * (i + 1)));
      }
      return { key: { id, remoteJid: jid, fromMe: true } };
    },
    async readMessages() {},
    async groupFetchAllParticipating() {
      return Object.fromEntries(GROUPS.map((g) => [g.id, { id: g.id, subject: g.name, participants: DRIVERS.map((d) => ({ id: d.jid })) }]));
    },
  };
  const publisher = createRidePublisher({
    file: path.join(dir, "ride-publish.json"),
    getSock: () => sock,
    onChange: () => app.publishChanged(phone),
    groupName: (id) => GROUPS.find((g) => g.id === id)?.name || "קבוצה",
    onError,
  });
  const support = createSupport({ file: path.join(dir, "support.json"), onChange: () => app.supportChanged(phone), onError });

  const app = createDriverApp({
    dir,
    isApproved: (p) => p === phone,
    getProfile: () => ({ name: "חשבון הדגמה", whatsappLinked: true, whatsappState: "connected" }),
    isBotOnline: () => true,
    sendCode: async () => {},
    authOptions: { fixedCode: String(code), limits: DEMO_LIMITS },
    describeRide: ({ cleanedText }) => ({ text: cleanedText, ...describeRoute(cleanedText), group: GROUPS[0].name, source: "whatsapp", groupJid: GROUPS[0].id, dispatcher: DISPATCHER.name, contact: null, chatJid: DISPATCHER.jid }),
    // שום דבר לא נשלח: הנסיעה מסומנת כ"ביקשת", והסדרן לדוגמה עונה בצ'אט ומאשר
    claimRide: async () => {
      later(() => incoming(DISPATCHER, "ק"), answerMs);
      return { success: true };
    },
    getSession: () => ({ status: "connected", sock }),
    getPublisher: () => publisher,
    // אין וואטסאפ אמיתי שישלח את הודעת האישור: ההדגמה מאשרת לבד
    onChatPairing: (_phone, code) => later(() => app.ingestChats(sock, {
      type: "notify",
      messages: [{ key: { remoteJid: DISPATCHER.jid, id: messageId(), fromMe: true }, message: { conversation: `${CONFIRM_PREFIX} ${code}` }, messageTimestamp: Math.floor(Date.now() / 1000) }],
    }, phone), answerMs),
    support,
    sendReport: async () => true,
    getSearch: () => search,
    describeSearch,
    listGroups: async () => GROUPS.map((g) => ({ ...g, size: DRIVERS.length })),
    onError,
  });

  return {
    handle: app.handle,
    // האם הבקשה שייכת לחשבון ההדגמה: לפי המספר, לפי הקוד שביקש או לפי הכניסה שלו
    owns(req) {
      const url = String(req.originalUrl || req.url || "").split("?")[0];
      if (!url.startsWith("/api/app/")) return false;
      if (url === "/api/app/auth/request") return normalizeMobile(req.body?.phone) === phone;
      if (url === "/api/app/auth/verify") return app.auth.hasChallenge(req.body?.challengeId);
      return Boolean(app.auth.authenticate(req.headers?.authorization));
    },
    shutdown() {
      clearInterval(timer);
      timers.forEach(clearTimeout);
      publisher.shutdown();
      support.flush();
      app.shutdown();
    },
  };
}

// אותו driverApp, ורק הבקשות של חשבון ההדגמה הולכות לשרת הנפרד שלו
export function withDemoAccount(driverApp, { env = process.env, ...options }) {
  let demo = null;
  try {
    demo = createDemoApp({ phone: env.DEMO_LOGIN_PHONE || "0500000000", code: env.DEMO_LOGIN_CODE, ...options });
  } catch (err) {
    // תקלה בהדגמה לעולם לא עוצרת את הנהגים
    options.onError?.(err);
  }
  if (!demo) return driverApp;
  return {
    ...driverApp,
    handle: (req, res, next) => (demo.owns(req) ? demo : driverApp).handle(req, res, next),
    shutdown() {
      demo.shutdown();
      driverApp.shutdown();
    },
  };
}

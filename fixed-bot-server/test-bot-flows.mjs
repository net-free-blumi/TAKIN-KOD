// בדיקת מסלול מלא: index.js האמיתי + שרת האתר האמיתי + וואטסאפ מדומה.
// הרצה: node test-bot-flows.mjs (רץ על עותק זמני, לא פותח שום חיבור לוואטסאפ / טלגרם ולא נוגע בנתונים)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import { EventEmitter } from "node:events";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "wa-flows-"));
const DATA = new Set(["users.json", "users.backup.json", "searches.json", "lid-map.json", "group-metadata.json", "onboarding-alerts.json", "telegram-bot-links.json", "ui-settings.json"]);
for (const f of fs.readdirSync(here)) {
  if ((f.endsWith(".js") || f === "admin-api.mjs" || f.endsWith(".json")) && !DATA.has(f)) fs.copyFileSync(path.join(here, f), path.join(tmp, f));
}
fs.symlinkSync(path.join(here, "street-points"), path.join(tmp, "street-points"), "junction");
fs.symlinkSync(path.join(here, "node_modules"), path.join(tmp, "node_modules"), "junction");

function patch(file, from, to) {
  const p = path.join(tmp, file);
  const s = fs.readFileSync(p, "utf8");
  if (!s.includes(from)) throw new Error(`test seam missing in ${file}: ${from}`);
  fs.writeFileSync(p, s.replace(from, to));
}
patch("session-manager.js", "function buildSocket(version, state, { pairing = false } = {}) {", "function buildSocket(version, state, { pairing = false } = {}) {\n  return globalThis.__fakeBuild(state);");
patch("session-manager.js", "async function getWaVersion() {", "async function getWaVersion() {\n  return [2, 3000, 1];");
patch("session-manager.js", "export function getMainBotSock() {", "export function getMainBotSock() {\n  return globalThis.__main;");
patch("session-manager.js", "export function getMainBotStatus() {", "export function getMainBotStatus() {\n  return { ...mainBotStatus, connected: globalThis.__mainUp };");
patch("telegram-manager.js", "export async function claimTelegramRide(", "export async function claimTelegramRide() { return globalThis.__tgClaim(); }\nasync function claimTelegramRideReal(");
patch("telegram-manager.js", "export async function requestTelegramCode(", "export async function requestTelegramCode() { return { ok: true }; }\nasync function requestTelegramCodeReal(");
fs.appendFileSync(path.join(tmp, "index.js"), "\nexport { handleIncomingMessage as __handle, sentAlertsCache as __alerts, billing as __billing, support as __support, connectTelegramManager as __connectTelegram };\n");

const ADMIN = "972500000001";
const DRIVER = "972500000002";
const SECOND = "972500000003";
fs.writeFileSync(path.join(tmp, "users.json"), JSON.stringify({ botPhone: "972500000099", adminPhone: ADMIN, cooldownHours: 24, approvedUsers: [{ phone: ADMIN, name: "מנהל", role: "admin" }], pendingUsers: [] }));

const port = await new Promise((resolve) => {
  const srv = net.createServer().listen(0, "127.0.0.1", () => {
    const p = srv.address().port;
    srv.close(() => resolve(p));
  });
});
Object.assign(process.env, { WA_NO_BOOT: "1", AUTO_UPDATE: "0", DASHBOARD_PORT: String(port), DASHBOARD_PASSWORD: "flow-test", INTERACTIVE_VARIANT: "D", BOT_PHONE: "972500000099", TELEGRAM_BOT_TOKEN: "" });
const cwd = process.cwd();
process.chdir(tmp);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = []; // כל מה שהבוט הראשי שלח
const driverOut = []; // מה שנשלח מהחשבון של הנהג
const sockets = [];
let codeNo = 0;
let appToken = "";

globalThis.__mainUp = true;
globalThis.__main = {
  user: { id: "972500000099:1@s.whatsapp.net" },
  async relayMessage(jid, message, opts) {
    const im = message.interactiveMessage || message.viewOnceMessage?.message?.interactiveMessage;
    const buttons = im.nativeFlowMessage.buttons.map((b) => ({ name: b.name, p: JSON.parse(b.buttonParamsJson) }));
    out.push({ jid, text: im.body.text, buttons, id: opts.messageId });
    return opts.messageId;
  },
  async sendMessage(jid, content) {
    out.push({ jid, text: content.text ?? (content.sticker ? "<sticker>" : ""), buttons: [] });
    return { key: { id: `T${out.length}` }, message: {} };
  },
};

globalThis.__fakeBuild = (state) => {
  const ev = new EventEmitter();
  const sock = {
    ev,
    authState: state,
    user: state.creds.me,
    ws: { close() {} },
    end() {},
    async sendMessage(jid, content, opts) {
      await sleep(40); // שליחה אמיתית לוקחת זמן - כאן נוצר המרוץ של לחיצה כפולה
      if (globalThis.__driverSendFails) throw new Error("send failed");
      driverOut.push({ jid, content, quoted: opts?.quoted });
      return { key: { id: globalThis.__uniqueIds ? `D${driverOut.length}` : "D" }, message: {} };
    },
    async relayMessage() {},
    async requestPairingCode(phone) {
      const code = `ABCD${String(++codeNo).padStart(4, "0")}`;
      // בדיוק מה ש-Baileys עושה בבקשת קוד, לפני שהנהג הזין אותו
      Object.assign(state.creds, { pairingCode: code, me: { id: `${phone}@s.whatsapp.net`, name: "~" } });
      ev.emit("creds.update", state.creds);
      // וואטסאפ סירב לבקשת הקוד (למשל יותר מדי ניסיונות) - מגיע כשגיאת iq מיד אחרי הבקשה
      if (globalThis.__pairingRefuse) sock.__pairingRefused = { ...globalThis.__pairingRefuse, at: Date.now() };
      return code;
    },
  };
  sockets.push(sock);
  if (!state.creds.me) setTimeout(() => ev.emit("connection.update", { qr: "fake-qr" }), 10);
  return sock;
};

let failed = 0;
const check = (name, cond, extra = "") => {
  console.info(`${cond ? "✅" : "❌"} ${name}${cond ? "" : ` ${extra}`}`);
  if (!cond) failed++;
};
const realLog = console.log;
console.log = () => {};

try {
  const bot = await import(pathToFileURL(path.join(tmp, "index.js")).href);
  const sm = await import(pathToFileURL(path.join(tmp, "session-manager.js")).href);
  const um = await import(pathToFileURL(path.join(tmp, "users-manager.js")).href);
  const ui = await import(pathToFileURL(path.join(tmp, "bot-ui.js")).href);
  const ix = await import(pathToFileURL(path.join(tmp, "interactive.js")).href);

  let msgNo = 0;
  const receive = async (phone, message) => {
    const from = out.length;
    await bot.__handle(globalThis.__main, { messages: [{ key: { remoteJid: `${phone}@s.whatsapp.net`, id: `IN${++msgNo}`, fromMe: false }, pushName: "בדיקה", messageTimestamp: Math.floor(Date.now() / 1000), message }] }, { isMainBot: true });
    return out.slice(from);
  };
  const type = (phone, text) => receive(phone, { conversation: text });
  const tap = (phone, id) => receive(phone, { interactiveResponseMessage: { body: { text: "תווית הכפתור" }, nativeFlowResponseMessage: { name: "quick_reply", paramsJson: JSON.stringify({ id }) } } });
  const ids = (msgs) => msgs.flatMap((m) => m.buttons).flatMap((b) =>
    b.name === "single_select" ? b.p.sections.flatMap((s) => s.rows.map((r) => r.id)) : b.name === "quick_reply" ? [b.p.id] : []);
  const textOf = (msgs) => msgs.map((m) => m.text).join("\n");
  const confused = (msgs) => /לא הבנתי/.test(textOf(msgs));
  const archiveDir = path.join(tmp, "auth", "_archive");
  const archives = () => (fs.existsSync(archiveDir) ? fs.readdirSync(archiveDir) : []);
  const last = () => sockets.at(-1);
  const pairSuccess = async (phone) => {
    const s = last();
    Object.assign(s.authState.creds, { registered: true, account: { details: "x" }, me: { id: `${phone}:7@s.whatsapp.net` } });
    s.ev.emit("creds.update", s.authState.creds);
    await sleep(150);
    s.ev.emit("connection.update", { connection: "close", lastDisconnect: { error: { output: { statusCode: 515 } } } });
    await sleep(1400);
    last().ev.emit("connection.update", { connection: "open" });
    await sleep(200);
  };

  // ---------- הצטרפות ----------
  let r = await type(DRIVER, "שלום");
  check("לא מאושר: הודעה עם כפתור מצב בקשה", ids(r).includes(ui.CMD.requestStatus));
  check("מנהל: בקשה עם כפתורי אשר / דחה", ids(r).includes(`אשר ${DRIVER}`) && ids(r).includes(`דחה ${DRIVER}`));
  r = await tap(DRIVER, ui.CMD.requestStatus);
  check("מצב בקשה נענה גם בתוך זמן הצינון", /ממתינה/.test(textOf(r)));
  r = await tap(ADMIN, `אשר ${DRIVER}`);
  check("אישור בלחיצה: הנהג מקבל כפתור חבר", um.isUserApproved(DRIVER) && ids(r).includes("חבר אותי"));

  // ---------- קוד, קוד חדש, פקיעה ----------
  r = await tap(DRIVER, "חבר אותי");
  const copy = r.flatMap((m) => m.buttons).find((b) => b.name === "cta_copy");
  check("קוד: כפתור העתקה עם הקוד המדויק", copy?.p.copy_code === "ABCD0001", textOf(r));
  check("קוד: כפתורי קוד חדש ועזרה", ids(r).includes("קוד חדש") && ids(r).includes("עזרה בחיבור"));
  check("קוד: נשלח גם לבד להעתקה ידנית", r.at(-1).text === "ABCD0001");
  await sleep(150);
  check("קוד שלא הוזן אינו חשבון מקושר", sm.getDriverLinkState(DRIVER) === "unlinked");
  r = await tap(DRIVER, "קוד חדש");
  check("קוד חדש בתוך 45 שניות: מחזיר את הקוד התקף", r.at(-1).text === "ABCD0001" && /בעוד \d+ שניות/.test(textOf(r)));

  const realNow = Date.now;
  Date.now = () => realNow() + 50_000;
  r = await tap(DRIVER, "קוד חדש");
  Date.now = realNow;
  check("קוד חדש אחרי ההמתנה: קוד אחר בצימוד נקי", r.at(-1).text === "ABCD0002", textOf(r));
  check("קוד חדש: אומר שהקוד הקודם בוטל, ולאיזה מספר הקוד", /הקוד הקודם בוטל/.test(textOf(r)) && /למספר \*050-/.test(textOf(r)), textOf(r));

  await sleep(150);
  let mark = out.length;
  last().ev.emit("connection.update", { connection: "close", lastDisconnect: { error: { output: { statusCode: 408 } } } });
  await sleep(150);
  r = out.slice(mark);
  check("קוד שפג: הודעה אחת עם כפתור קוד חדש", r.length === 1 && /פג/.test(r[0].text) && ids(r).includes("קוד חדש"));

  Date.now = () => realNow() + 100_000;
  r = await tap(DRIVER, "קוד חדש");
  Date.now = realNow;
  check("אחרי פקיעה מתקבל קוד חדש", r.at(-1).text === "ABCD0003", textOf(r));
  await sleep(150);
  mark = out.length;
  last().ev.emit("connection.update", { connection: "close", lastDisconnect: { error: { output: { statusCode: 401 } } } });
  await sleep(150);
  check("401 על קוד שלא הוזן לא נחשב ניתוק מהטלפון", !/הוסר מהמכשירים/.test(textOf(out.slice(mark))));

  // וואטסאפ סירב לקוד: לא שולחים לנהג קוד מת, אלא הסבר
  globalThis.__pairingRefuse = { code: "429", text: "rate-overlimit" };
  Date.now = () => realNow() + 150_000;
  r = await tap(DRIVER, "קוד חדש");
  Date.now = realNow;
  delete globalThis.__pairingRefuse;
  check("קוד שוואטסאפ סירב לו לא נשלח לנהג", !r.some((m) => /^ABCD/.test(m.text || "")) && /חוסם זמנית/.test(textOf(r)), textOf(r));
  await sleep(100);
  const adminTrouble = () => out.filter((m) => m.jid.startsWith(ADMIN) && /מתקשה לחבר/.test(m.text || ""));
  check("סירוב של וואטסאפ: המנהל מקבל הודעה עם מה להסביר", adminTrouble().length === 1 && /מה להגיד לו/.test(adminTrouble()[0].text), textOf(adminTrouble()));

  // הקוד הוזן בטלפון אבל החיבור לא הושלם: הסבר לנהג, והמנהל לא מוצף (כבר קיבל הודעה על הנהג הזה)
  Date.now = () => realNow() + 175_000;
  await tap(DRIVER, "קוד חדש");
  Date.now = realNow;
  await sleep(150);
  mark = out.length;
  last().__pairingCodeEntered = Date.now();
  last().ev.emit("connection.update", { connection: "close", lastDisconnect: { error: { output: { statusCode: 408 } } } });
  await sleep(150);
  r = out.slice(mark);
  check("קוד שהוזן ולא הושלם: הסבר מותאם עם טיפים", /הקוד הוזן/.test(textOf(r)) && /שיהיה קל יותר/.test(textOf(r)) && ids(r).includes("קוד חדש"), textOf(r));
  check("הודעה למנהל לכל היותר פעם ב-6 שעות לנהג", adminTrouble().length === 1, textOf(adminTrouble()));

  Date.now = () => realNow() + 230_000;
  await tap(DRIVER, "קוד חדש");
  Date.now = realNow;
  await sleep(150);
  mark = out.length;
  await pairSuccess(DRIVER);
  r = out.slice(mark);
  check("חיבור ראשון (כולל 515): ברכה עם תפריט", r.some((m) => m.jid.startsWith(DRIVER) && /חובר בהצלחה/.test(m.text) && m.buttons.length), textOf(r));
  check("חיבור ראשון: המנהל מקבל התראה", r.some((m) => m.jid.startsWith(ADMIN)));

  // ---------- חיפושים ----------
  r = await type(DRIVER, "תפריט");
  const menuIds = ids(r);
  check("בתפריט אין כפתורי נסיעות", !menuIds.some((id) => /פנוי|^פ /.test(id)) && menuIds.length === 10 && menuIds.includes("עמלות") && menuIds.includes("הפצה") && menuIds.includes("אפליקציה"), menuIds.join()); // כולל הפצה, ההפצות שלי, רשימות הפצה ועמלות (10 = המקסימום ברשימה בוואטסאפ)
  r = await type(DRIVER, "פנוי שמש");
  check("חיפוש בהקלדה", um.getUserSearch(DRIVER).active && ids(r).includes("תפוס"));
  r = await type(DRIVER, "פנוי ים");
  check("חיפוש נוסף: הוסף / החלף / ביטול", ["הוסף", "החלף", "ביטול"].every((id) => ids(r).includes(id)));
  await tap(DRIVER, "הוסף");
  check("הוסף", um.getUserSearch(DRIVER).searches.length === 2);
  r = await tap(DRIVER, "החלף");
  check("לחיצה כפולה על שאלה שטופלה", /אין בקשה/.test(textOf(r)));
  await type(DRIVER, "פ שמש ים");
  await type(DRIVER, "2");
  check("2 בהקלדה עדיין מחליף", um.getUserSearch(DRIVER).searches.length === 1);
  await type(DRIVER, "פנוי בב");
  await type(DRIVER, "1");
  check("1 בהקלדה עדיין מוסיף", um.getUserSearch(DRIVER).searches.length === 2);

  r = await tap(DRIVER, "החיפושים שלי");
  const [firstRemove] = ids(r).filter((id) => id.startsWith("הסר חיפוש"));
  const keep = um.getUserSearch(DRIVER).searches[1].displayText;
  await tap(DRIVER, firstRemove);
  await tap(DRIVER, firstRemove);
  check("הסרה מהודעה ישנה לא מוחקת חיפוש אחר", um.getUserSearch(DRIVER).searches.length === 1 && um.getUserSearch(DRIVER).searches[0].displayText === keep);
  await type(DRIVER, "מחק 1");
  check("מחק 1 בהקלדה עדיין עובד", !um.getUserSearch(DRIVER).active);
  await type(DRIVER, "פנוי שמש");
  await type(DRIVER, "הסר חיפוש 1");
  check("הסר חיפוש 1 בהקלדה", !um.getUserSearch(DRIVER).active);

  // ---------- פקודות מוקלדות ותיקות ----------
  for (const cmd of ["עזרה", "סטטוס", "מדריך", "הוראות", "מדריך שימוש", "מדריך טלגרם", "הוראות טלגרם", "בוט טלגרם", "טלגרם בוט", "סטטוס טלגרם", "נתק", "ניתוק", "איפוס", "חבר אותי", "קוד", "ווב", "חבר טלגרם", "תפוס", "עצור", "סגור"]) {
    r = await type(DRIVER, cmd);
    check(`פקודה: ${cmd}`, r.length > 0 && !confused(r));
  }

  // ---------- כל כפתור בכל מסך ----------
  const search = { active: true, searches: [{ mode: "city_all", origin: "בית שמש", destination: null, displayText: "בית שמש (בתוך ומחוץ לעיר)" }] };
  const none = { active: false, searches: [] };
  const states = ["connected", "reconnecting", "logged_out", "unlinked"];
  const cards = [];
  for (const linkState of states) {
    for (const s of [search, none]) {
      for (const telegram of [{ connected: false }, { connected: true }]) {
        for (const botLink of [{ enabled: false }, { enabled: true, linked: false, link: "https://t.me/x", username: "x" }, { enabled: true, linked: true, username: "x" }]) {
          const c = { linkState, search: s, telegram, botLink };
          for (const fn of ["menuCard", "searchesCard", "howSearchCard", "howClaimCard", "guideCard", "connectionsCard", "connectHelpCard", "telegramCard", "telegramBotCard", "disconnectCard", "appCard"]) cards.push(ui[fn](c));
        }
      }
      cards.push(ui.siteSearchCard({ before: search, after: s, linkState }));
    }
    cards.push(ui.alreadyLinkedCard(linkState));
  }
  cards.push(ui.awaitingApprovalCard({ name: "א" }), ui.approvedCard({ name: "א" }), ui.needPhoneCard(), ui.pairingCodeCard("ABCD1234"), ui.pairingExpiredCard(), ui.pairingWaitCard(5), ui.pairingFailedCard("x"), ui.welcomeCard(), ui.reconnectedCard(), ui.loggedOutCard(), ui.telegramCodeSentCard(), ui.telegramConnectedCard("x"), ui.telegramConnectedCard("x", { enabled: true, linked: false, link: "https://t.me/x?start=1", username: "x" }), ui.telegramErrorCard("x"), ui.disconnectedWaCard(), ui.disconnectedTgCard(), ui.searchStartedCard({ search }), ui.searchStoppedCard(), ui.searchExistsCard({ search }), ui.searchUpdatedCard({ title: "x", search }), ui.nothingPendingCard(), ui.nightlyStopCard("x"), ui.notUnderstoodCard({ search }));

  const tooBig = [];
  const all = new Set();
  for (const c of cards) {
    if ((c.buttons || []).length + (c.menu ? 1 : 0) > 3) tooBig.push(`יותר מ-3: ${c.text.slice(0, 30)}`);
    for (const b of c.buttons || []) {
      if (b.text.length > 24) tooBig.push(b.text);
      if (b.id) all.add(b.id);
    }
    if (c.menu && c.menu.label.length > 24) tooBig.push(c.menu.label);
    for (const sec of c.menu?.sections || []) {
      if (!sec.rows.length || sec.rows.length > 10 || sec.title.length > 24) tooBig.push(sec.title);
      for (const row of sec.rows) {
        if (row.title.length > 24 || row.description.length > 72 || row.id.length > 50) tooBig.push(row.title);
        all.add(row.id);
      }
    }
  }
  check("כל המסכים במגבלות וואטסאפ", !tooBig.length, [...new Set(tooBig)].join(" | "));
  const dead = [];
  for (const id of all) {
    if (id === "נתק וואטסאפ" || id === ui.CMD.requestStatus) continue; // נבדקים בנפרד
    r = await tap(DRIVER, id);
    if (!r.length || confused(r)) dead.push(id);
  }
  check(`אין כפתורים מתים (${all.size} פעולות)`, !dead.length, dead.join(" | "));
  check("גיבוי טקסט כולל את כל הפעולות", cards.every((c) => {
    const t = ix.cardToText(c);
    return [...(c.buttons || []), ...(c.menu?.sections || []).flatMap((s) => s.rows)].every((x) => !x.id || t.includes(x.id));
  }));

  // ---------- כפתור ת ----------
  bot.__alerts.set("ALERT1", { msgId: "ALERT1", rawText: "שמש 100", rideData: { cleanedText: "שמש 100" }, groupName: "קבוצה", groupJid: "120363000000000001@g.us", senderName: "סדרן", senderPhone: "972500000004", originalMsgKey: { id: "G1", remoteJid: "120363000000000001@g.us" }, originalMessage: { conversation: "שמש 100" }, sentAt: Date.now() });
  r = await tap(DRIVER, `${ix.CLAIM_BUTTON_PREFIX}ALERT1`);
  check("כפתור ת שולח תפיסה לקבוצה", driverOut.some((m) => m.jid.endsWith("@g.us")) && /נשלחה. בהצלחה/.test(textOf(r)), textOf(r));

  // ---------- תפיסה כפולה ----------
  const addAlert = (id, extra = {}) =>
    bot.__alerts.set(id, { msgId: id, driverPhone: DRIVER, rawText: "שמש 100", rideData: { cleanedText: "שמש 100" }, groupName: "קבוצה", groupJid: "120363000000000001@g.us", senderName: "סדרן", senderPhone: "972500000004", originalMsgKey: { id: `G${id}`, remoteJid: "120363000000000001@g.us" }, originalMessage: { conversation: "שמש 100" }, sentAt: Date.now(), ...extra });
  const claimId = (id) => `${ix.CLAIM_BUTTON_PREFIX}${id}`;
  const groupSends = (from) => driverOut.slice(from).filter((m) => m.jid.endsWith("@g.us")).length;
  const privateSends = (from) => driverOut.slice(from).filter((m) => !m.jid.endsWith("@g.us")).length;

  addAlert("DBL1");
  let sentFrom = driverOut.length;
  await Promise.all(Array.from({ length: 5 }, () => tap(DRIVER, claimId("DBL1"))));
  check("5 לחיצות בו זמנית: שליחה אחת לקבוצה ואחת לסדרן", groupSends(sentFrom) === 1 && privateSends(sentFrom) === 1, `${groupSends(sentFrom)}/${privateSends(sentFrom)}`);
  sentFrom = driverOut.length;
  r = await tap(DRIVER, claimId("DBL1"));
  check("לחיצה מאוחרת יותר: לא שולח שוב", driverOut.length === sentFrom && /כבר נשלחה/.test(textOf(r)));
  r = await receive(DRIVER, { extendedTextMessage: { text: "ת", contextInfo: { stanzaId: "DBL1" } } });
  check("ת בציטוט אחרי כפתור: לא שולח שוב", driverOut.length === sentFrom, textOf(r));

  addAlert("DBL2", { sentAt: Date.now() + 5 });
  sentFrom = driverOut.length;
  await type(DRIVER, "תן");
  await type(DRIVER, "תן");
  check("תן פעמיים בהקלדה: שליחה אחת", groupSends(sentFrom) === 1, String(groupSends(sentFrom)));

  addAlert("DBL3");
  addAlert("DBL4");
  sentFrom = driverOut.length;
  await Promise.all([tap(DRIVER, claimId("DBL3")), tap(DRIVER, claimId("DBL4"))]);
  check("שתי נסיעות שונות: שתיהן נשלחות", groupSends(sentFrom) === 2);

  addAlert("DBL5");
  sentFrom = driverOut.length;
  await Promise.all([tap(DRIVER, claimId("DBL5")), bot.claimRideFromWeb("DBL5", DRIVER)]);
  check("וואטסאפ ואתר יחד: שליחה אחת", groupSends(sentFrom) === 1, String(groupSends(sentFrom)));

  addAlert("DBL6");
  globalThis.__driverSendFails = true;
  await tap(DRIVER, claimId("DBL6"));
  globalThis.__driverSendFails = false;
  sentFrom = driverOut.length;
  await tap(DRIVER, claimId("DBL6"));
  check("שליחה שנכשלה: אפשר לנסות שוב", groupSends(sentFrom) === 1);

  let tgCalls = 0;
  let tgOk = true;
  globalThis.__tgClaim = async () => { tgCalls++; await sleep(40); return { ok: tgOk, message: "נשלח", reason: "נכשל" }; };
  addAlert("DBL7", { isTelegram: true });
  await Promise.all([tap(DRIVER, claimId("DBL7")), tap(DRIVER, claimId("DBL7")), bot.claimRideFromWeb("DBL7", DRIVER)]);
  check("טלגרם: תפיסה אחת", tgCalls === 1, String(tgCalls));
  addAlert("DBL8", { isTelegram: true });
  tgOk = false;
  await tap(DRIVER, claimId("DBL8"));
  tgOk = true;
  tgCalls = 0;
  await tap(DRIVER, claimId("DBL8"));
  check("טלגרם: כשל מאפשר ניסיון חוזר", tgCalls === 1);

  const savedAlerts = fs.readdirSync(tmp).find((f) => /alerts-cache/.test(f));
  check("התפיסה נשמרת מיד (הפעלה מחדש לא תשלח שוב)", Boolean(savedAlerts && JSON.parse(fs.readFileSync(path.join(tmp, savedAlerts), "utf8")).DBL1?.claimed));

  // ---------- חיפוש שנדלק בטעות ----------
  const chat = [
    "מה קורה בירושלים", "יש פקקים בירושלים", "מה המצב בבית שמש", "שמש חמה היום", "אני גר בירושלים",
    "אני לא מחפש", "אני לא מחפש נסיעות", "מחפש דירה בירושלים", "מישהו מחפש טרמפ", "מה זה פנימי",
    "איך עושים צמצם", "תודה רבה מירושלים", "נסעתי לחיפה", "הייתי אתמול בצפת", "יש אירוע במירון",
    "ירושלים?", "שבת שלום מבני ברק", "כמה עולה לאשדוד", "הלכתי לתל אביב", "גשם בטבריה",
    "אני בדרך למודיעין עילית", "לא רוצה פנימי", "הבן שלי בביתר", "ירושלים שמש 150", "למה אין נסיעות בירושלים",
    "מתי יש מנחה בנתבג", "אלעד תתקשר אלי", "שמש הבוקר", "חיפה יפה", "שלום ירושלים",
  ];
  const lit = [];
  for (const t of chat) {
    um.stopUserSearch(DRIVER);
    await type(DRIVER, t);
    if (um.getUserSearch(DRIVER).active) lit.push(t);
  }
  check(`הודעות רגילות לא מדליקות חיפוש (${chat.length})`, !lit.length, lit.join(" | "));

  const commands = [
    "פנוי שמש", "פנוי ים", "פנוי מירון", "פנוי שמש פנימי", "פנוי פנימי ים", "פנוי ירושלים לבית שמש", "פנוי פ שמש",
    "פ שמש", "פ ים שמש", "פ שמש ים", "פ ים בב", "פ בב לאשדוד", "פ שמש למוע", "פ פ שמש", "פ פנימי שמש",
    "שמש", "ים", "מירון", "בב", "בית שמש", "ירושלים", "נתבג", "חיפה", "ביתר עילית", "בני ברק", "תל אביב",
    "שמש פנימי", "פנימי ים", "פנימי בית שמש", "פנימי", "פנימי רמה ד", "שמש פ", "ים פ", "שמש צמצם", "ים צמצם", "שמש צמצום",
    "שמש ים", "ירושלים לבית שמש", "מחפש שמש", "מחפש נסיעה מירושלים לבית שמש", "אני מחפש בירושלים", "גם ירושלים", "ירושלים בבקשה",
    "שמש פנימי בלבד", "שמש פנימי ויוצא", "שמש!", "ירושלים.",
  ];
  const ignored = [];
  for (const t of commands) {
    um.stopUserSearch(DRIVER);
    await type(DRIVER, t);
    if (!um.getUserSearch(DRIVER).active) ignored.push(t);
  }
  check(`פקודות חיפוש ממשיכות לעבוד (${commands.length})`, !ignored.length, ignored.join(" | "));

  // בלי עיר מוכרת לא נדלק חיפוש ריק (origin "פנוי" לא מצא אף נסיעה), והנהג מקבל שאלה
  for (const [t, want] of [["פנוי", /מאיפה לחפש/], ["פנוי תפרח", /סביב תפרח/], ["פנוי בלהבלה", /לא מכיר/]]) {
    um.stopUserSearch(DRIVER);
    const reply = await type(DRIVER, t);
    check(`"${t}" לא מדליק חיפוש ריק ומקבל תשובה`, !um.getUserSearch(DRIVER).active && want.test(JSON.stringify(reply)), JSON.stringify(reply).slice(0, 200));
  }

  // ---------- עצירה בטעות ----------
  const stopChat = [
    "הכביש סגור", "אני לא תפוס", "יש כביש סגור בירושלים", "הכל סגור בשבת", "המחסום סגור", "הקו תפוס",
    "לא תפוס", "תפוס?", "אתה תפוס?", "השער סגור", "עצור בצד", "סגור על זה", "המעבר סגור עכשיו", "הכל סגור",
    "למה אתה תפוס", "שוטר אמר לי עצור", "אל תעשה תפוס", "החניון סגור", "הטלפון שלו תפוס", "פנוי שמש הכביש סגור",
  ];
  const stopped = [];
  for (const t of stopChat) {
    um.stopUserSearch(DRIVER);
    await type(DRIVER, "פנוי שמש");
    r = await type(DRIVER, t);
    const st = um.getUserSearch(DRIVER);
    if (!st.active || st.pendingSearch || !ids(r).includes("תפוס")) stopped.push(t);
  }
  check(`הודעות רגילות לא עוצרות חיפוש, והבוט מציע לעצור (${stopChat.length})`, !stopped.length, stopped.join(" | "));

  const stopCommands = [
    "תפוס", "עצור", "סגור", "תפוס!", "🛑 תפוס", "תפוס תודה", "תודה תפוס", "אני תפוס", "אני כרגע תפוס", "אני סגור", "תפוס עכשיו",
    "עצור הכל", "עצור חיפוש", "עצור את החיפוש", "עצור את כל החיפושים", "סגור חיפוש", "סגור הכל", "מצב תפוס", "תפוס בבקשה",
    "תפוס תפוס", "עצור בבקשה את החיפוש", "תפוס בינתיים", "תפוס עד הערב", "תפוס עד 17", "אני תפוס בנסיעה", "טוב תפוס", "עצור רגע",
  ];
  const notStopped = [];
  for (const t of stopCommands) {
    um.stopUserSearch(DRIVER);
    await type(DRIVER, "פנוי שמש");
    await type(DRIVER, t);
    if (um.getUserSearch(DRIVER).active) notStopped.push(t);
  }
  check(`פקודות עצירה ממשיכות לעבוד (${stopCommands.length})`, !notStopped.length, notStopped.join(" | "));

  // ---------- ת לפרטי / לבקש פה ----------
  const GROUP = "120363000000000001@g.us";
  const DISPATCHER = "972500000004@s.whatsapp.net";
  const ASKED = "972544469835@s.whatsapp.net";
  const privateId = (id) => `${ix.CLAIM_PRIVATE_PREFIX}${id}`;
  const ASK_TEXT = "תא סבא 120\nהירקון זמנים\n➖➖➖🦅\nלבקש פה👇\n+972 54-446-9835";

  mark = out.length;
  const alertMsg = await ix.sendRideAlertInteractive(globalThis.__main, `${DRIVER}@s.whatsapp.net`, { body: "שמש 100" });
  const alertButtons = out[mark].buttons;
  const alertRows = alertButtons[1].p.sections.flatMap((sec) => sec.rows);
  check("התראה: עדיין 2 כפתורים, ות לפרטי ראשון בתפריט", alertButtons.length === 2 && /לפרטי/.test(alertRows[0].title) && alertRows[0].id === privateId(alertMsg.key.id), JSON.stringify(alertRows[0]));
  check("התראה: תפוס נשאר בתפריט", alertRows.some((x) => x.id === "תפוס"));
  // הורדת האפליקציה מהתפריט: קישור לדף באתר
  for (const word of ["אפליקציה", "הורד אפליקציה", "הורדת האפליקציה"]) {
    r = await type(DRIVER, word);
    check(`"${word}": כרטיס האפליקציה עם קישור להורדה`, /תפסתי בוט/.test(textOf(r)) && textOf(r).includes(ui.APP_PAGE_URL), textOf(r).slice(0, 80));
  }
  // "קיבלתי" / "לא קיבלתי" בהקלדה: על הבקשה האחרונה של הנהג (ביקש נסיעה קודם בבדיקה)
  r = await type(DRIVER, "קיבלתי");
  check("\"קיבלתי\" בהקלדה: סימון בלי שאלות", /סימנתי שקיבלת/.test(textOf(r)) && !(r.buttons || []).length, textOf(r).slice(0, 80));
  // תותים לסדרן: הקלדה על הבקשה האחרונה, "סכום אחר" ואז מספר, וסיכום החודש
  r = await type(DRIVER, "תותים 15%");
  check("\"תותים 15%\": נקלט כעמלה לסדרן (לא הגדרת הפצה)", /לא מצאתי את הנסיעה|נשמר: 15%/.test(textOf(r)), textOf(r).slice(0, 80));
  r = await type(DRIVER, "feeo:NOPE123");
  check("תותים: סכום או אחוז אחר מבקש מספר", /כמה להוריד לסדרן/.test(textOf(r)), textOf(r).slice(0, 80));
  r = await type(DRIVER, "20");
  check("תותים: המספר שאחרי נקלט לנסיעה מהכפתור", /לא מצאתי את הנסיעה/.test(textOf(r)), textOf(r).slice(0, 80));
  r = await type(DRIVER, "feep:12:NOPE123");
  check("תותים: כפתור 12% על נסיעה שלא קיימת", /לא מצאתי את הנסיעה/.test(textOf(r)), textOf(r).slice(0, 80));
  r = await type(DRIVER, "תותים קבוע 10%");
  check("תותים קבוע 10%: ברירת מחדל חדשה", /ברירת המחדל: 10%/.test(textOf(r)), textOf(r).slice(0, 80));
  r = await type(DRIVER, "החודש");
  check("\"החודש\": הכנסות היום והחודש", /ההכנסות שלך/.test(textOf(r)), textOf(r).slice(0, 80));
  r = await type(DRIVER, "לא קיבלתי");
  check("\"לא קיבלתי\" בהקלדה: שאלה אם למחוק", /למחוק את הנסיעה/.test(textOf(r)), textOf(r).slice(0, 80));
  r = await type(DRIVER, "השאר ברשימה");
  check("\"השאר ברשימה\": נשארת", /נשארת ברשימה/.test(textOf(r)), textOf(r).slice(0, 80));
  r = await type(DRIVER, "miss:NOPE123");
  check("לא קיבלתי מכפתור: שאלה אם למחוק", /למחוק את הנסיעה/.test(textOf(r)), textOf(r).slice(0, 80));
  const tgLinked = ui.telegramConnectedCard("x", { enabled: true, linked: false, link: "https://t.me/bot?start=abc", username: "bot" });
  check("אחרי חיבור טלגרם: כפתור וקישור לבוט הטלגרם", tgLinked.buttons.some((b) => b.url === "https://t.me/bot?start=abc") && tgLinked.text.includes("https://t.me/bot?start=abc"));
  check("במדריך: כפתור הורדה ותפריט הסברים", ui.guideCard().buttons.some((b) => b.url === ui.APP_PAGE_URL) && ui.guideCard().menu.sections.flatMap((x) => x.rows).some((x) => x.id === "אפליקציה"));
  // גוגל פליי: כבוי בלי קבוצה, ומופיע בכרטיס האפליקציה ובברכה כשהיא מוגדרת
  const savedGroup = process.env.PLAY_GROUP_URL;
  delete process.env.PLAY_GROUP_URL;
  check("גוגל פליי: בלי קבוצה אין קישור", ![ui.appCard({ approved: true }), ui.welcomeCard({ approved: true })].some((c) => c.text.includes(ui.PLAY_TEST_URL)));
  process.env.PLAY_GROUP_URL = "https://groups.google.com/g/test-group";
  check("גוגל פליי: עם קבוצה שני הקישורים מופיעים, והאתר נשאר", [ui.appCard({ approved: true }), ui.welcomeCard({ approved: true })].every((c) => [ui.PLAY_TEST_URL, "https://groups.google.com/g/test-group", ui.APP_PAGE_URL].every((u) => c.text.includes(u))));
  check("גוגל פליי: מי שלא אושר לא מקבל קישור", ![ui.appCard(), ui.welcomeCard(), ui.appCard({ approved: false }), ui.approvedCard({ name: "א" }), ui.awaitingApprovalCard({ name: "א" })].some((c) => /groups\.google|play\.google/.test(c.text)));
  process.env.PLAY_GROUP_URL = "https://example.com/g/x";
  check("גוגל פליי: כתובת שאינה קבוצת גוגל לא נשלחת", ui.playSteps(true) === "");
  if (savedGroup === undefined) delete process.env.PLAY_GROUP_URL;
  else process.env.PLAY_GROUP_URL = savedGroup;
  check("התפריט הכללי לא השתנה", !ui.MAIN_MENU.sections.flatMap((sec) => sec.rows).some((x) => /לפרטי/.test(x.title)));

  addAlert(alertMsg.key.id);
  sentFrom = driverOut.length;
  await tap(DRIVER, alertRows[0].id);
  let sent = driverOut.slice(sentFrom);
  check("ת לפרטי: רק לסדרן, בלי קבוצה", sent.length === 1 && sent[0].jid === DISPATCHER, JSON.stringify(sent.map((m) => m.jid)));
  check("ת לפרטי: עם ציטוט הודעת הקבוצה", sent[0]?.quoted?.key?.remoteJid === GROUP && /שמש 100/.test(sent[0]?.quoted?.message?.conversation || ""));

  addAlert("PM2", { sentAt: Date.now() + 1000 });
  sentFrom = driverOut.length;
  await receive(DRIVER, { extendedTextMessage: { text: "ת לפרטי", contextInfo: { stanzaId: "PM2" } } });
  check("ת לפרטי בהקלדה", driverOut.length === sentFrom + 1 && driverOut.at(-1).jid === DISPATCHER);

  addAlert("PM3", { senderPhone: "זמין בקבוצה", senderJid: "87467076137026@lid" });
  sentFrom = driverOut.length;
  await tap(DRIVER, privateId("PM3"));
  check("ת לפרטי: סדרן עם מספר מוסתר", driverOut.length === sentFrom + 1 && driverOut.at(-1).jid === "87467076137026@lid");

  addAlert("PM4", { senderPhone: "זמין בקבוצה", senderJid: GROUP });
  sentFrom = driverOut.length;
  r = await tap(DRIVER, privateId("PM4"));
  check("ת לפרטי בלי יעד פרטי: לא שולח כלום, ובטח לא לקבוצה", driverOut.length === sentFrom && /לא נשלחה/.test(textOf(r)), textOf(r));
  await tap(DRIVER, claimId("PM4"));
  check("אחרי כשל בפרטי אפשר ללחוץ ת רגיל", groupSends(sentFrom) === 1);

  addAlert("PM5");
  sentFrom = driverOut.length;
  await Promise.all([tap(DRIVER, privateId("PM5")), tap(DRIVER, claimId("PM5"))]);
  check("ת לפרטי ואז ת מיד: בקשה אחת בלבד", driverOut.length === sentFrom + 1 && groupSends(sentFrom) === 0);

  for (const [id, how] of [["ASK1", claimId], ["ASK2", privateId]]) {
    addAlert(id, { rawText: ASK_TEXT });
    sentFrom = driverOut.length;
    await tap(DRIVER, how(id));
    sent = driverOut.slice(sentFrom);
    check(`לבקש פה + מספר (${id}): רק למספר, עם ציטוט`, sent.length === 1 && sent[0].jid === ASKED && sent[0].quoted?.key?.remoteJid === GROUP && sent[0].quoted.message.conversation === ASK_TEXT, JSON.stringify(sent.map((m) => m.jid)));
  }
  addAlert("ASK3", { rawText: ASK_TEXT });
  sentFrom = driverOut.length;
  await bot.claimRideFromWeb("ASK3", DRIVER);
  check("לבקש פה מהאתר: רק למספר", driverOut.length === sentFrom + 1 && driverOut.at(-1).jid === ASKED);

  addAlert("ASK4", { rawText: "שמש 100\nלבקש פה 0544469835\nנסיעות דרייבוט" });
  sentFrom = driverOut.length;
  await tap(DRIVER, claimId("ASK4"));
  check("המספר שאחרי לבקש פה גובר על המילה דרייבוט", driverOut.length === sentFrom + 1 && driverOut.at(-1).jid === ASKED);

  addAlert("ASK5", { rawText: "שמש 100\n*ווצאפ* ☚ wa.me/972552732722?text=ת+401288" });
  sentFrom = driverOut.length;
  await tap(DRIVER, privateId("ASK5"));
  check("דרייבוט: עדיין הקוד לבוט בלבד", driverOut.length === sentFrom + 1 && driverOut.at(-1).jid.startsWith("972552732722") && driverOut.at(-1).content.text === "ת 401288");

  // הנסיעה מהצילום: "לבקש במס הזה בלבד 👇" ומספר בשורה הבאה. ת רגיל לא נשלח לקבוצה, רק למספר
  const ONLY_TEXT = "12:00\nשמש קרית יערים 120ש\nרמה ד\n\nלבקש במס הזה בלבד👇🏻\n054-4469835\n🚕✨ תחנת 8080* ✨🚕\n\n🚨 ימים אחרונים לצירופים‼️\n🔥 50 ₪ לחודש בלבד!\n⏳ ההרשמה עומדת להיסגר!\n📲 להצטרפות: 052-235-5024";
  for (const [id, how] of [["ONLY1", claimId], ["ONLY2", privateId]]) {
    addAlert(id, { rawText: ONLY_TEXT });
    sentFrom = driverOut.length;
    await tap(DRIVER, how(id));
    sent = driverOut.slice(sentFrom);
    check(`לבקש במס הזה בלבד (${id}): לא בקבוצה, רק למספר`, groupSends(sentFrom) === 0 && sent.length === 1 && sent[0].jid === ASKED, JSON.stringify(sent.map((m) => m.jid)));
  }
  addAlert("ONLY3", { rawText: ONLY_TEXT });
  sentFrom = driverOut.length;
  await bot.claimRideFromWeb("ONLY3", DRIVER);
  check("לבקש במס הזה בלבד מהאתר / מהאפליקציה: רק למספר", groupSends(sentFrom) === 0 && driverOut.at(-1).jid === ASKED);

  addAlert("ASK6", { rawText: "שמש 100\nטלפון הלקוח 0544469835" });
  sentFrom = driverOut.length;
  await tap(DRIVER, claimId("ASK6"));
  check("מספר בלי לבקש פה: ת רגיל עדיין שולח לקבוצה", groupSends(sentFrom) === 1);

  tgCalls = 0;
  addAlert("ASK7", { isTelegram: true, rawText: ASK_TEXT, groupJid: null, originalMsgKey: null });
  sentFrom = driverOut.length;
  await tap(DRIVER, claimId("ASK7"));
  sent = driverOut.slice(sentFrom);
  check("טלגרם + לבקש פה: רק למספר, עם הנסיעה בגוף ההודעה", tgCalls === 0 && sent.length === 1 && sent[0].jid === ASKED && /> /.test(sent[0].content.text));
  addAlert("ASK8", { isTelegram: true, senderPhone: "זמין בטלגרם", groupJid: null, originalMsgKey: null });
  sentFrom = driverOut.length;
  await tap(DRIVER, privateId("ASK8"));
  check("טלגרם + ת לפרטי בלי מספר: לא נוגע בקבוצה", tgCalls === 0 && driverOut.length === sentFrom);

  const mx = await import(pathToFileURL(path.join(tmp, "matcher.js")).href);
  const N = "972544469835";
  const asked = [
    "לבקש פה 0544469835", "לבקש פה: 054-4469835", "לבקש פה👇\n+972 54-446-9835", "לבקש בה 0544469835", "לבקש 0544469835",
    "לבקש ב. 054 446 9835", "*לבקש פה*\n*0544469835*", "לבקש כאן 👈 0544469835", "לבקש רק פה 0544469835", "לבקש בפרטי 0544469835",
    "לבקש במספר 972544469835", "לבקשות 0544469835", "לבקש פה wa.me/972544469835", "לבקש פה https://wa.me/+972544469835",
    "תבקשו פה 0544469835", "לפנות למספר 0544469835", "מבקשים רק פה 👇 0544469835", "ת לפה 0544469835", "לבקש בווצאפ 0544469835",
    "לבקש במס הזה בלבד👇🏻\n054-4469835", "לבקש במספר הזה בלבד 0544469835", "לבקש רק במספר הזה בלבד: 054-4469835", "לבקש במס' הזה 054-4469835",
  ];
  const missed = asked.filter((t) => mx.extractRequestPhone?.(`שמש 100\n${t}`) !== N);
  check(`נוסחי לבקש פה (${asked.length})`, !missed.length, missed.join(" | "));
  const notAsked = [
    "טלפון 0544469835", "0544469835", "לקוח 0544469835 מחכה", "לא לבקש פה 0544469835", "אין לבקש 0544469835", "לבקש בקבוצה\nסדרן 0544469835",
    "לבקש פה", "לבקש ב 100 שמש יער", "רמת אשכול 0544469835", "לבקש פה ולא להתקשר ללקוח 0544469835", "לבקש פה 054446983512", "לבקש פה 026412345",
  ];
  const wrong = notAsked.filter((t) => !mx.extractRequestPhone || mx.extractRequestPhone(`שמש 100\n${t}`));
  check(`בלי נוסח כזה אין כלל מיוחד (${notAsked.length})`, !wrong.length, wrong.join(" | "));

  // ---------- האתר ----------
  const base = `http://127.0.0.1:${port}/api`;
  let token = "";
  const api = async (route, body) => {
    const res = await fetch(base + route, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    return res.json();
  };
  await sleep(200);
  token = (await api("/login", { password: "flow-test" })).token;
  um.stopUserSearch(DRIVER);
  mark = out.length;
  let res = await api("/search", { phone: "0500000002", command: "פנוי שמש" });
  r = out.slice(mark);
  check("אתר: התחלה -> הודעה לנהג", res.driverNotice === "sent" && r.some((m) => m.jid.startsWith(DRIVER) && /הופעל לך חיפוש מהאתר/.test(m.text)), JSON.stringify(res));
  mark = out.length;
  res = await api("/search", { phone: DRIVER, command: "פנוי שמש" });
  check("אתר: אותו חיפוש -> אין הודעה כפולה", res.driverNotice === "unchanged" && out.length === mark);
  mark = out.length;
  res = await api("/search", { phone: DRIVER, command: "פנוי ים פנימי" });
  check("אתר: החלפה -> מציג גם את הקודם", /במקום/.test(textOf(out.slice(mark))));
  mark = out.length;
  res = await api("/search/stop", { phone: DRIVER });
  check("אתר: עצירה -> הודעה לנהג", res.driverNotice === "sent" && /נעצר מהאתר/.test(textOf(out.slice(mark))));
  await api("/search", { phone: DRIVER, command: "פנוי שמש" });
  mark = out.length;
  res = await api("/search", { phone: DRIVER, command: "תפוס" });
  check("אתר: תפוס כפקודה -> הודעה לנהג", res.driverNotice === "sent" && /נעצר מהאתר/.test(textOf(out.slice(mark))));
  addAlert("API1");
  res = await api("/rides/claim", { rideId: "API1", driverPhone: DRIVER });
  const again = await api("/rides/claim", { rideId: "API1", driverPhone: DRIVER });
  check("אתר: תפיסה חוזרת לא מוצגת כהצלחה", res.ok === true && again.ok === false && /כבר נשלחה/.test(again.error || ""), JSON.stringify(again));
  addAlert("API2");
  globalThis.__driverSendFails = true;
  res = await api("/rides/claim", { rideId: "API2", driverPhone: DRIVER });
  globalThis.__driverSendFails = false;
  check("אתר: כשל בשליחה לא מוצג כהצלחה", res.ok === false, JSON.stringify(res));

  await api("/search", { phone: DRIVER, command: "פנוי שמש" });
  res = await api("/search", { phone: DRIVER, command: "הכביש סגור" });
  check("אתר: משפט עם סגור לא עוצר ולא מחליף חיפוש", res.ok === false && um.getUserSearch(DRIVER).active && /שמש/.test(um.getUserSearch(DRIVER).displayText), JSON.stringify(res));
  res = await api("/search", { phone: DRIVER, command: "תפוס!" });
  check("אתר: תפוס! עוצר", res.ok === true && !um.getUserSearch(DRIVER).active);
  // חיפוש לפי מיקום מהאפליקציה / מהאתר: נקודה, ואחר כך "פנוי" + origin (המתג באפליקציה ישנה)
  res = await api("/search", { phone: DRIVER, command: "סביב 31.92612,35.02213 5" });
  let nearSaved = um.getUserSearch(DRIVER).searches[0];
  check("אתר/אפליקציה: סביב נקודה -> חיפוש מיקום שנשמר עם הנקודה", res.ok && nearSaved?.mode === "near" && nearSaved.lat === 31.92612 && nearSaved.place === "חשמונאים" && res.search?.searches?.[0]?.mode === "near", JSON.stringify(nearSaved));
  res = await api("/search", { phone: DRIVER, command: `פנוי ${nearSaved.origin}` });
  nearSaved = um.getUserSearch(DRIVER).searches[0];
  check("אתר/אפליקציה: \"פנוי\" + השם של חיפוש המיקום מפעיל אותו שוב", res.ok && nearSaved?.mode === "near" && nearSaved.radiusKm === 5, JSON.stringify(res));
  res = await api("/search", { phone: DRIVER, command: "סביב 40.1,35.0 5" });
  check("אתר/אפליקציה: נקודה מחוץ לישראל נדחית", res.ok === false, JSON.stringify(res));
  await api("/search", { phone: DRIVER, command: "תפוס" });

  globalThis.__mainUp = false;
  res = await api("/search", { phone: DRIVER, command: "פנוי ים" });
  check("אתר: בוט מנותק -> השינוי נשמר והאתר אומר שלא נשלח", res.driverNotice === "offline" && um.getUserSearch(DRIVER).active);
  globalThis.__mainUp = true;
  mark = out.length;
  await api("/search", { phone: ADMIN, command: "פנוי שמש" });
  check("אתר: מספר המנהל מקבל טקסט בלי כפתורי נהג", out.length === mark + 1 && !out.at(-1).buttons.length);

  // ---------- נהג מקושר שמתחבר מחדש לא מנותק ----------
  const before = archives().length;
  last().ev.emit("connection.update", { connection: "close", lastDisconnect: { error: { output: { statusCode: 428 } } } });
  await sleep(100);
  r = await tap(DRIVER, "קוד חדש");
  check("428: 'קוד חדש' לא נוגע בחיבור", /מתחבר מחדש/.test(textOf(r)) && archives().length === before);
  let refused = false;
  try { await sm.requestDriverPairingCode(DRIVER, {}); } catch (e) { refused = e.code === "ALREADY_LINKED"; }
  check("428: גם בקשת קוד מהאתר נחסמת", refused && archives().length === before);
  check("428: ביטול צימוד לא מנתק", sm.cancelDriverPairing(DRIVER).cancelled === false);
  r = await type(DRIVER, "פנוי בב");
  check("428: חיפושים ממשיכים לעבוד", r.length > 0 && !r.some((m) => ids([m]).includes("חבר אותי")));
  await sleep(3300);
  mark = out.length;
  last().ev.emit("connection.update", { connection: "open" });
  await sleep(200);
  check("חיבור מחדש רגיל לא שולח ברכה", out.length === mark, textOf(out.slice(mark)));

  // ---------- הפצת נסיעה ----------
  {
    const dsock = last();
    const G1 = "120363000000000001@g.us";
    const G2 = "120363000000000002@g.us";
    dsock.groupFetchAllParticipating = async () => ({
      [G1]: { id: G1, subject: "נהגי שמש" },
      [G2]: { id: G2, subject: "נסיעות ים" },
    });
    const groupMsg = (id, extra) => bot.__handle(dsock, { messages: [{
      key: { remoteJid: G1, id, fromMe: false, participant: "972533333333@s.whatsapp.net", ...extra?.key },
      pushName: "יוסי", messageTimestamp: Math.floor(Date.now() / 1000), message: extra?.message,
    }] }, { isMainBot: false, driverPhone: DRIVER });

    r = await type(DRIVER, "הקבוצות שלי");
    check("הפצה: הקבוצות שלי עם מספרים", /1\. נהגי שמש/.test(textOf(r)) && /2\. נסיעות ים/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "הפץ שמש ים 180\nלקוח: 054-312-8890");
    check("הפצה: כל הרשימות ריקות", /ריקות/.test(textOf(r)) && !ids(r).some((id) => id.startsWith("שלח הפצה")), textOf(r));
    r = await type(DRIVER, "הוסף להפצה 1 2");
    check("הפצה: הוספה לרשימה בהקלדה", /עודכנה: 2 קבוצות/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "הפץ שמש ים 180\nלקוח: 054-312-8890");
    check("הפצה: תצוגה מקדימה וכפתור לרשימה", ids(r).includes("שלח הפצה 1") && /לא יפורסם/.test(textOf(r)), textOf(r));
    const before = driverOut.length;
    r = await tap(DRIVER, "שלח הפצה 1");
    await sleep(200);
    const published = driverOut.slice(before);
    check("הפצה: יצאה לקבוצה הראשונה מהוואטסאפ של הנהג, בלי מספר הלקוח",
      published.length === 1 && published[0].jid === G1 && published[0].content.text === "שמש ים 180" && !/0543128890|054-312|🆔|נסיעה מספר/.test(published[0].content.text), JSON.stringify(published));
    check("הפצה: כפתור עצירה", ids(r).some((id) => /^עצור הפצה \d+$/.test(id)), ids(r).join());

    // הנהג רואה את ההודעה של עצמו בקבוצה (במראה החדש): לא מגיעה אליו כנסיעה
    mark = out.length;
    await groupMsg("OWN1", { key: { fromMe: true, participant: undefined }, message: { conversation: published[0]?.content.text || "שמש ים 180" } });
    await sleep(100);
    check("הפצה: הנסיעה שהנהג הפיץ לא חוזרת אליו כהתראה", out.length === mark, textOf(out.slice(mark)));

    // "ת 4" בלי ציטוט מיד אחרי ההפצה: מגיע כמבקש, אבל לא עוצר
    await groupMsg("PLAIN1", { key: { participant: "972544444445@s.whatsapp.net" }, message: { conversation: "ת 4" } });
    await sleep(150);
    check("הפצה: ת 4 בלי ציטוט מגיע כמבקש עם סימון",
      out.slice(mark).some((m) => /מבקש לנסיעה/.test(m.text) && /בלי ציטוט/.test(m.text) && /054-444-4445/.test(m.text)), textOf(out.slice(mark)));
    check("הפצה: בלי ציטוט לא עוצר", !out.slice(mark).some((m) => /נעצרה/.test(m.text)));
    // שיחה רגילה בקבוצה לא נחשבת
    mark = out.length;
    await groupMsg("CHAT1", { key: { participant: "972544444446@s.whatsapp.net" }, message: { conversation: "מישהו יודע מה המצב בכביש 1?" } });
    await sleep(100);
    check("הפצה: הודעה רגילה בקבוצה לא נחשבת", !out.slice(mark).some((m) => /מבקש לנסיעה/.test(m.text)));

    // תשובה בציטוט: עוצרת, ומגיעה לנהג עם שם, טלפון וקבוצה
    await groupMsg("REQ1", { message: { extendedTextMessage: { text: "ת 5 דק", contextInfo: { stanzaId: "D" } } } });
    await sleep(300);
    r = out.slice(mark);
    const request = r.find((m) => /מבקש לנסיעה/.test(m.text));
    check("הפצה: מבקש מגיע עם שם, טלפון, קבוצה ומה כתב",
      Boolean(request) && /יוסי/.test(request.text) && /053-333-3333/.test(request.text) && /נהגי שמש/.test(request.text) && /ת 5 דק/.test(request.text), textOf(r));
    // יוסי הוא המבקש השני (הראשון כתב "ת 4" בלי ציטוט)
    const giveId = ids(r).find((id) => /^תן נסיעה \d+ 2$/.test(id));
    check("הפצה: כפתור תן לו", Boolean(giveId), ids(r).join());
    check("הפצה: סיכום עם המשך לשאר", r.some((m) => /נעצרה כי מישהו ביקש/.test(m.text)) && ids(r).some((id) => /^המשך הפצה \d+$/.test(id)), textOf(r));
    check("הפצה: לא נשלח לקבוצה השנייה", !driverOut.slice(before).some((s) => s.jid === G2));

    const beforeGive = driverOut.length;
    r = await tap(DRIVER, giveId);
    const given = driverOut.slice(beforeGive);
    check("הפצה: תן לו שולח בפרטי את הנסיעה ואת מספר הלקוח",
      given.length === 1 && given[0].jid === "972533333333@s.whatsapp.net" && /0543128890/.test(given[0].content.text), JSON.stringify(given));
    r = await type(DRIVER, "שלח הפצה 1");
    check("הפצה: אין טיוטה שנייה לשלוח", /אין נסיעה שמחכה/.test(textOf(r)), textOf(r));

    // אחרי "תן לו": ביצע / לא לקח, ואז תודה עם עמלה
    const jobId = giveId.split(" ")[2];
    r = await tap(DRIVER, `לא לקח ${jobId} 2`);
    check("הפצה: לא לקח - אפשר להמשיך להפיץ", ids(r).some((id) => id === `המשך הפצה ${jobId}`), ids(r).join());
    const beforeDismiss = driverOut.length;
    r = await type(DRIVER, `הסר מבקש ${jobId} 1`);
    check("הפצה: הסר מבקש - מסומן הוסר, בלי הודעה אליו", /1\. .*🗑️ הוסר/.test(textOf(r)) && driverOut.length === beforeDismiss, textOf(r));
    r = await type(DRIVER, `החזר מבקש ${jobId} 1`);
    check("הפצה: החזר מבקש", !/🗑️ הוסר/.test(textOf(r)), textOf(r));
    r = await tap(DRIVER, `ביצע ${jobId} 2`);
    check("הפצה: ביצע - כפתור תודה ועמלה", ids(r).includes(`שלח תודה ${jobId} 2`), ids(r).join());
    r = await type(DRIVER, "עמלה 6");
    check("הפצה: עמלה קבועה", /6 ₪ קבוע/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "ביט 050-1234567");
    r = await type(DRIVER, "עמלה 10%");
    check("הפצה: עמלה באחוזים ואמצעי תשלום, עם דוגמה", /10% ממחיר הנסיעה/.test(textOf(r)) && /ביט: 050-1234567/.test(textOf(r)) && /עמלה 10%: 18 ₪/.test(textOf(r)), textOf(r));
    const beforeThanks = driverOut.length;
    r = await tap(DRIVER, `שלח תודה ${jobId} 2`);
    const thanks = driverOut.slice(beforeThanks);
    check("הפצה: הודעת תודה ועמלה מהוואטסאפ של הנהג",
      thanks.length === 1 && thanks[0].jid === "972533333333@s.whatsapp.net" && /מחיר הנסיעה: 180 ₪/.test(thanks[0].content.text) && /עמלה 10%: 18 ₪/.test(thanks[0].content.text) && /ביט: 050-1234567/.test(thanks[0].content.text),
      JSON.stringify(thanks));
    check("הפצה: מספר הנסיעה בהודעת התודה ובמה שקיבל בפרטי", new RegExp(`🆔 נסיעה מספר ${jobId}`).test(thanks[0]?.content.text) && new RegExp(`🆔 נסיעה מספר ${jobId}`).test(given[0]?.content.text));
    // עמלה ידנית מהבוט: "שלח תודה <הפצה> <מבקש> עמלה 15"
    const beforeManual = driverOut.length;
    r = await type(DRIVER, `שלח תודה ${jobId} 2 עמלה 15`);
    const manual = driverOut.slice(beforeManual);
    check("הפצה: עמלה ידנית מהבוט", manual.length === 1 && /עמלה: 15 ₪/.test(manual[0].content.text) && !/10%/.test(manual[0].content.text), JSON.stringify(manual));
    // מעקב עמלות: מי שילם ומי לא, סימון, תזכורת וסיכום חודשי
    r = await type(DRIVER, "עמלות");
    check("עמלות: מי לא שילם, עם כפתור שילם", /לא שילמו \(1\) · 15 ₪/.test(textOf(r)) && /יוסי/.test(textOf(r)) && ids(r).includes(`שולמה עמלה ${jobId} 2`), textOf(r) + ids(r).join());
    const beforeRemind = driverOut.length;
    r = await type(DRIVER, `תזכורת עמלה ${jobId} 2`);
    check("עמלות: תזכורת לא מיד אחרי התודה", /12 השעות/.test(textOf(r)) && driverOut.length === beforeRemind, textOf(r));
    r = await tap(DRIVER, `שולמה עמלה ${jobId} 2`);
    check("עמלות: סימון ששילם", /כולם שילמו/.test(textOf(r)) && /שילמו לאחרונה:\* יוסי 15 ₪/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "סיכום עמלות");
    check("עמלות: סיכום חודשי", /הרווחת מהפצות: 15 ₪/.test(textOf(r)) && /שולם: 15 ₪/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, `לא שולמה עמלה ${jobId} 2`);
    check("עמלות: ביטול סימון", /לא שילמו \(1\)/.test(textOf(r)), textOf(r));
    // מי שחייב שלח תמונה לנהג בפרטי (אולי אישור העברה): הודעה מיוחדת בבוט עם כפתור שילם
    mark = out.length;
    await bot.__handle(dsock, { messages: [{
      key: { remoteJid: "972533333333@s.whatsapp.net", id: "IMG1", fromMe: false },
      pushName: "יוסי", messageTimestamp: Math.floor(Date.now() / 1000),
      message: { imageMessage: { mimetype: "image/jpeg" } },
    }] }, { isMainBot: false, driverPhone: DRIVER });
    await sleep(200);
    r = out.slice(mark);
    check("עמלות: תמונה ממי שחייב - הודעה מיוחדת עם כפתור שילם", r.some((x) => x.jid.startsWith(DRIVER) && /📸💰/.test(x.text) && /אישור העברה/.test(x.text)) && ids(r).includes(`שולמה עמלה ${jobId} 2`), textOf(r) + ids(r).join());
    mark = out.length;
    await bot.__handle(dsock, { messages: [{
      key: { remoteJid: "972544444449@s.whatsapp.net", id: "IMG2", fromMe: false },
      pushName: "זר", messageTimestamp: Math.floor(Date.now() / 1000),
      message: { imageMessage: { mimetype: "image/jpeg" } },
    }] }, { isMainBot: false, driverPhone: DRIVER });
    await sleep(200);
    check("עמלות: בקשה לצילום מסך בהודעת התודה", /שלח לי צילום מסך/.test(thanks[0]?.content.text || ""), thanks[0]?.content.text);
    check("עמלות: תמונה ממי שלא חייב - בלי הודעה", !out.slice(mark).some((x) => /📸💰/.test(x.text)), textOf(out.slice(mark)));
    // חובות לפי נהג
    r = await type(DRIVER, "חובות");
    check("חובות: רשימה לפי נהג", /חובות לפי נהג/.test(textOf(r)) && /1 חייבים לך 15 ₪/.test(textOf(r)) && ids(r).includes("חוב 0533333333"), textOf(r) + ids(r).join());
    r = await tap(DRIVER, "חוב 0533333333");
    check("חובות: כרטיס נהג עם כפתור סגירה", /חייב 15 ₪/.test(textOf(r)) && ids(r).includes("סגור חוב 0533333333"), textOf(r) + ids(r).join());
    r = await type(DRIVER, "סגור חוב 053-333-3333 ביט");
    check("חובות: סגירת חוב עם אמצעי תשלום", /החוב של .* נסגר/.test(textOf(r)) && /אין חוב פתוח/.test(textOf(r)) && /שולם בביט/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, `ויתור עמלה ${jobId} 2`);
    check("חובות: ויתור על עמלה", /ויתרת על העמלה/.test(textOf(r)) && /🎁 ויתרת/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, `בטל ויתור ${jobId} 2`);
    check("חובות: ביטול ויתור מחזיר לחוב", /חייב 15 ₪/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "תזכורת אוטומטית 3");
    check("עמלות: תזכורת אוטומטית", /פועלת/.test(textOf(r)) && /3 ימים/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "תזכורת אוטומטית כבוי");
    check("עמלות: כיבוי תזכורת אוטומטית", /כבויה/.test(textOf(r)), textOf(r));

    // מישהו כתב לנהג בפרטי, עם ציטוט ההודעה בקבוצה ("השב בפרטי")
    mark = out.length;
    await bot.__handle(dsock, { messages: [{
      key: { remoteJid: "972544444444@s.whatsapp.net", id: "PRIV1", fromMe: false },
      pushName: "אבי", messageTimestamp: Math.floor(Date.now() / 1000),
      message: { extendedTextMessage: { text: "אני יכול", contextInfo: { stanzaId: "D", remoteJid: G1 } } },
    }] }, { isMainBot: false, driverPhone: DRIVER });
    await sleep(200);
    r = out.slice(mark);
    check("הפצה: השב בפרטי מגיע לנהג כמבקש", r.some((m) => /מבקש בפרטי/.test(m.text) && /אבי/.test(m.text) && /054-444-4444/.test(m.text)), textOf(r));

    r = await type(DRIVER, "ההפצות שלי");
    check("הפצה: ההפצות שלי עם תפריט לפתיחה", ids(r).includes(`הפצה ${jobId}`), ids(r).join());
    r = await tap(DRIVER, `הפצה ${jobId}`);
    check("הפצה: כרטיס הפצה עם המבקשים והמצב", /יוסי ביצע/.test(textOf(r)) && /אבי/.test(textOf(r)) && ids(r).includes(`מחק הפצה ${jobId}`), textOf(r));
    r = await type(DRIVER, `ערוך הפצה ${jobId}\nשמש ים 200`);
    check("הפצה: עריכה בבוט", /הנוסח עודכן/.test(textOf(r)) && /שמש ים 200/.test(textOf(r)), textOf(r));
    // סגירה בלי תשלום: בלי שום הודעה לאף אחד
    const beforeClose = driverOut.length;
    r = await type(DRIVER, `סגור הפצה ${jobId}`);
    check("הפצה: סגור הפצה בלי תשלום ובלי הודעה", /נסגרה/.test(textOf(r)) && driverOut.length === beforeClose, textOf(r));
    r = await tap(DRIVER, `מחק הפצה ${jobId}`);
    r = await type(DRIVER, "ההפצות שלי");
    check("הפצה: אחרי מחיקה מהרשימה היא לא מופיעה", /אין לך הפצות/.test(textOf(r)), textOf(r));

    // קבוצה מועדפת: אותה נסיעה משתי קבוצות. התראה אחת, ו"ת" יוצא בקבוצה המועדפת
    r = await type(DRIVER, "קבוצה מועדפת 2");
    check("קבוצה מועדפת: נשמרת בבוט", /"נסיעות ים" מועדפת/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "קבוצות מועדפות");
    check("קבוצות מועדפות: רשימה", /1\. נסיעות ים/.test(textOf(r)), textOf(r));
    um.stopUserSearch(DRIVER);
    await type(DRIVER, "פנוי שמש");
    const PREF_RIDE = "שמש בב 260\nרמה ד לחזון איש";
    const rideFrom = (group, id) => bot.__handle(dsock, { messages: [{
      key: { remoteJid: group, id, fromMe: false, participant: "972544440001@s.whatsapp.net" },
      pushName: "סדרן", messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: PREF_RIDE },
    }] }, { isMainBot: false, driverPhone: DRIVER });
    mark = out.length;
    await rideFrom(G1, "PREF1");
    await sleep(100);
    await rideFrom(G2, "PREF2");
    await sleep(200);
    const prefOut = out.slice(mark).filter((m) => m.jid.startsWith(DRIVER));
    check("קבוצה מועדפת: התראה אחת בלבד", prefOut.filter((m) => /^שמש בב 260/.test(m.text)).length === 1, textOf(prefOut));
    check("קבוצה מועדפת: מעבר שקט, בלי הודעה נוספת לנהג", !prefOut.some((m) => /קבוצה מועדפת/.test(m.text)), textOf(prefOut));
    const prefAlert = [...bot.__alerts.entries()].find(([, v]) => v.rawText === PREF_RIDE);
    check("קבוצה מועדפת: ההתראה עברה לקבוצה המועדפת", prefAlert?.[1].groupJid === G2 && prefAlert[1].originalMsgKey?.id === "PREF2", JSON.stringify(prefAlert?.[1]?.groupJid));
    const beforePref = driverOut.length;
    await tap(DRIVER, claimId(prefAlert[0]));
    const prefSent = driverOut.slice(beforePref).filter((m) => m.jid.endsWith("@g.us"));
    check("קבוצה מועדפת: ת יוצא בקבוצה המועדפת", prefSent.length === 1 && prefSent[0].jid === G2 && prefSent[0].quoted?.key?.id === "PREF2", JSON.stringify(prefSent.map((m) => m.jid)));
    r = await type(DRIVER, "הסר קבוצה מועדפת 2");
    check("קבוצה מועדפת: הסרה", /כבר לא מועדפת/.test(textOf(r)), textOf(r));

    // ---------- חיפוש לפי מיקום ----------
    um.stopUserSearch(DRIVER);
    // המיקום שנשלח קודם מהאפליקציה (סביב נקודה) כבר ידוע לבוט
    r = await type(DRIVER, "סביבי 5");
    check("סביבי: משתמש במיקום ששלח מהאפליקציה", um.getUserSearch(DRIVER).searches[0]?.place === "חשמונאים", textOf(r));
    um.stopUserSearch(DRIVER);
    r = await receive(DRIVER, { locationMessage: { degreesLatitude: 31.9261, degreesLongitude: 35.0221 } });
    check("סיכת מיקום: כרטיס עם כפתורי רדיוס", /המיקום נקלט/.test(textOf(r)) && /חשמונאים/.test(textOf(r)) && ids(r).includes("סביבי 5"), textOf(r));
    check("סיכת מיקום: לא מפעילה חיפוש לבד", !um.getUserSearch(DRIVER).active);
    r = await tap(DRIVER, "סביבי 5");
    const nearNow = um.getUserSearch(DRIVER).searches[0];
    check("סביבי 5: חיפוש לפי מיקום עם הנקודה והרדיוס", nearNow?.mode === "near" && nearNow.radiusKm === 5 && Math.abs(nearNow.lat - 31.9261) < 0.001 && ids(r).includes("תפוס"), JSON.stringify(nearNow));
    const nearRide = (id, text) => bot.__handle(dsock, { messages: [{
      key: { remoteJid: G1, id, fromMe: false, participant: "972544440001@s.whatsapp.net" },
      pushName: "סדרן", messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: text },
    }] }, { isMainBot: false, driverPhone: DRIVER });
    mark = out.length;
    await nearRide("NEAR1", "מוע לבב 150");
    await nearRide("NEAR2", "שמש ים 170");
    await nearRide("NEAR3", "מכבים לנתבג 120");
    await sleep(200);
    const nearOut = textOf(out.slice(mark).filter((m) => m.jid.startsWith(DRIVER)));
    check("סביבי: נסיעה ממודיעין עילית (2 ק\"מ) מגיעה", /מוע לבב 150/.test(nearOut), nearOut);
    check("סביבי: נסיעה ממודיעין לנתב\"ג מגיעה", /מכבים לנתבג 120/.test(nearOut), nearOut);
    check("סביבי: נסיעה מבית שמש לא מגיעה", !/שמש ים 170/.test(nearOut), nearOut);
    r = await type(DRIVER, "פ סביב בית שמש 10");
    check("חיפוש מיקום שני: שואל להוסיף / להחליף", ids(r).includes("הוסף"), textOf(r));
    await tap(DRIVER, "הוסף");
    const nearList = um.getUserSearch(DRIVER).searches;
    check("מיקום אחד בכל פעם: החדש מחליף את הקודם", nearList.length === 1 && nearList[0].place === "בית שמש" && nearList[0].radiusKm === 10, JSON.stringify(nearList));
    r = await type(DRIVER, "סביב בלבלה 5");
    check("מקום לא מוכר: הודעה ברורה, החיפוש לא שונה", /לא מצאתי את המקום/.test(textOf(r)) && um.getUserSearch(DRIVER).searches[0].place === "בית שמש", textOf(r));
    um.stopUserSearch(DRIVER);

    // נוסח משלך להודעת החיוב, ושם משלך לרשימה
    r = await type(DRIVER, "נוסח הודעה");
    check("הפצה: נוסח הודעה מציג את ההודעה והשדות", /\{עמלה\}/.test(textOf(r)) && /ההודעה המוכנה/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "נוסח הודעה\nהיי {שם}, {עמלה} בביט {ביט}");
    check("הפצה: נוסח משלך נשמר ומוצג בדוגמה", /היי יוסי, 18 ₪ בביט 050-1234567/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "שם להפצה ירושלים מהיר");
    check("הפצה: שם משלך לרשימה", /ירושלים מהיר\* \(2\)/.test(textOf(r)) && /בוואטסאפ: הפצה/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "הוסף להפצה ד 2");
    check("הפצה: רשימה רביעית (הפצה ד)", /עודכנה: 1 קבוצות/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "רשימות הפצה");
    check("הפצה: מוצגות רק רשימות בשימוש ועוד אחת חדשה", /הפצה ד/.test(textOf(r)) && /רשימה חדשה\* \(הפצה ב\)/.test(textOf(r)) && !/הפצה ה/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "הפץ שמש ים 200");
    check("הפצה: השם החדש בכפתור הבחירה", r.some((m) => m.buttons.some((b) => /ירושלים מהיר/.test(b.p.display_text || ""))), JSON.stringify(r.map((m) => m.buttons)));

    // סדר, שינויים והחזרה, מהירות, חסימה ומועדפים
    r = await type(DRIVER, "סדר הפצה");
    check("סדר הפצה: רשימה ממוספרת", /1\. נהגי שמש\n2\. נסיעות ים/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "העבר בהפצה 2 ל 1");
    check("העבר בהפצה: הסדר התחלף", /1\. נסיעות ים\n2\. נהגי שמש/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "שינויים בהפצה");
    check("שינויים בהפצה: ההזזה רשומה", /1\. "נסיעות ים" הוזזה למקום 1/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "החזר שינוי 1");
    r = await type(DRIVER, "סדר הפצה");
    check("החזר שינוי: הסדר חזר", /1\. נהגי שמש\n2\. נסיעות ים/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "מהירות הפצה טורבו");
    check("מהירות הפצה: טורבו עם אזהרה", /מהירות הפצה: טורבו/.test(textOf(r)) && /על אחריותך/.test(textOf(r)), textOf(r));
    await type(DRIVER, "מהירות הפצה רגיל");
    r = await type(DRIVER, "חסום קבוצה 1");
    check("חסום קבוצה: לא מקבלים, הפרסום ממשיך", /לא תקבל נסיעות מ"נהגי שמש"/.test(textOf(r)) && /הפרסום אליה ממשיך/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "סדר הפצה");
    check("סדר הפצה: קבוצה חסומה מסומנת", /נהגי שמש 🚫/.test(textOf(r)), textOf(r));
    await type(DRIVER, "פתח קבוצה 1");
    r = await type(DRIVER, "מועדף 0544444444");
    check("מועדף: נוסף", /נוסף למועדפים/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "מועדפים");
    check("מועדפים: ברשימה", /054-4444444/.test(textOf(r)), textOf(r));
    // נסיעה מהסדרן המועדף מגיעה מסומנת ⭐
    um.stopUserSearch(DRIVER);
    await type(DRIVER, "פנוי שמש");
    mark = out.length;
    await bot.__handle(dsock, { messages: [{
      key: { remoteJid: G1, id: "FAV1", fromMe: false, participant: "972544444444@s.whatsapp.net" },
      pushName: "משה", messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: "פנימי שמש 45\nמרמה ג לנחל צאלים\n0544444444" },
    }] }, { isMainBot: false, driverPhone: DRIVER });
    await sleep(100);
    check("מועדף: ההתראה מסומנת ⭐", out.slice(mark).some((x) => x.jid.startsWith(DRIVER) && x.text.startsWith("⭐ *סדרן מועדף*")), textOf(out.slice(mark)));
    r = await type(DRIVER, "הסר מועדף 0544444444");
    check("הסר מועדף", /הוסר מהמועדפים/.test(textOf(r)), textOf(r));
  }

  // ---------- מראה ההתראה, מנוי וסיכום שבועי ----------
  {
    const dsock = last();
    const G9 = "120363000000000009@g.us";
    let n = 0;
    const rideIn = (text) => bot.__handle(dsock, { messages: [{
      key: { remoteJid: G9, id: `BILL${++n}`, fromMe: false, participant: "972544444444@s.whatsapp.net" },
      pushName: "משה", messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: text },
    }] }, { isMainBot: false, driverPhone: DRIVER });
    const billing = bot.__billing;
    um.stopUserSearch(DRIVER);
    await type(DRIVER, "פנוי שמש");
    mark = out.length;
    await rideIn("פנימי שמש 50\nמרמה ג לרמה ד");
    await sleep(100);
    r = out.slice(mark).filter((m) => m.jid.startsWith(DRIVER));
    const alert = r.find((m) => /^פנימי שמש 50/.test(m.text));
    check("התראה: הנסיעה, קו, סדרן וקבוצה. בלי כותרת, בלי לבקשה ובלי מספר", alert && /^פנימי שמש 50\nמרמה ג לרמה ד\n━+\n📞 \| .+\n👥 \| /.test(alert.text) && !/נסיעה חדשה|👇|🆔|נסיעה מספר/.test(alert.text), textOf(r));

    // נוסח משלך להתראות: נשמר, ומהנסיעה הבאה כך היא נראית
    r = await type(DRIVER, "נוסח התראה");
    check("נוסח התראה: מציג את המראה הרגיל והשדות", /המראה הרגיל/.test(textOf(r)) && /\{נסיעה\}/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "נוסח התראה\n🔔 {נסיעה}\n☎️ {סדרן}");
    check("נוסח התראה: נשמר", /הנוסח נשמר/.test(textOf(r)) && /🔔 שמש ים 180/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "נוסח התראה בלי שדה");
    check("נוסח התראה: בלי {נסיעה} נדחה", /חייב לכלול/.test(textOf(r)), textOf(r));
    mark = out.length;
    await rideIn("פנימי שמש 55\nמרמה ב לרמה ד");
    await sleep(100);
    check("נוסח התראה: ההתראה הבאה בנוסח של הנהג", out.slice(mark).some((m) => m.jid.startsWith(DRIVER) && /^🔔 פנימי שמש 55/.test(m.text) && /☎️ משה/.test(m.text)), textOf(out.slice(mark)));
    r = await type(DRIVER, "נוסח התראה רגיל");
    check("נוסח התראה רגיל: חזרה למראה הרגיל", /חזרת למראה הרגיל/.test(textOf(r)) && /ריש לקיש 12\n━+\n📞 \| /.test(textOf(r)) && !/נסיעה חדשה/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "נוסח פרסום");
    check("נוסח פרסום: מציג איך נראית נסיעה שמפיצים", /נוסח פרסום/.test(textOf(r)) && /\{נסיעה\}/.test(textOf(r)) && !/השיבו/.test(textOf(r)), textOf(r));

    r = await type(DRIVER, "מנוי");
    check("מנוי: כשהחיוב כבוי אין תשלום",/אין מנוי בתשלום/.test(textOf(r)), textOf(r));
    r = await type(ADMIN, "חיוב פועל");
    check("מנהל: חיוב פועל", billing.settings().enabled && /החיוב פועל/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "מנוי");
    check("מנוי: פרטי תשלום עם ביט/פייבוקס וכפתור שילמתי", /0515157166/.test(textOf(r)) && /25 ₪/.test(textOf(r)) && ids(r).includes("שילמתי"), textOf(r));
    check("מנוי: נהג קיים קיבל ניסיון", billing.get(DRIVER).status === "trial");

    // "שילמתי": המנהל מקבל מיד עם אשר / דחה, והנהג מתבקש לשלוח צילום
    mark = out.length;
    r = await tap(DRIVER, "שילמתי");
    const claimId = billing.claims({ pendingOnly: true })[0]?.id;
    let toAdmin = out.slice(mark).filter((m) => m.jid.startsWith(ADMIN));
    check("שילמתי: למנהל מיד עם אשר / דחה", claimId && ids(toAdmin).includes(`אשר תשלום ${claimId}`) && /כתב "שילמתי"/.test(textOf(toAdmin)), textOf(out.slice(mark)));
    check("שילמתי: הנהג מתבקש צילום מסך", r.some((m) => m.jid.startsWith(DRIVER) && /צילום מסך/.test(m.text)), textOf(r));

    // צילום מסך אחרי: מצטרף לאותה בקשה, מגיע למנהל עם אשר / דחה, והנהג מקבל אישור קבלה
    mark = out.length;
    r = await receive(DRIVER, { imageMessage: { mimetype: "image/jpeg" } });
    const all = out.slice(mark);
    toAdmin = all.filter((m) => m.jid.startsWith(ADMIN));
    check("צילום: אותה בקשה", billing.claims({ pendingOnly: true }).length === 1 && billing.claims({ pendingOnly: true })[0].id === claimId);
    check("צילום: למנהל עם כפתורי אשר / דחה", ids(toAdmin).includes(`אשר תשלום ${claimId}`) && ids(toAdmin).includes(`דחה תשלום ${claimId}`) && /הצילום בהודעה למעלה/.test(textOf(toAdmin)), textOf(all));
    check("צילום: הנהג קיבל 'קיבלנו'", all.some((m) => m.jid.startsWith(DRIVER) && /קיבלנו/.test(m.text)), textOf(all));

    // המנוי הסתיים: אין התראות, ופקודה מקבלת "המנוי הסתיים"
    billing.setDates(DRIVER, { end: "2020-01-01" });
    mark = out.length;
    await rideIn("פנימי שמש 60\nמהקריה לנחל לכיש");
    await sleep(100);
    check("הסתיים: לא נשלחת התראה", !out.slice(mark).some((m) => /^פנימי שמש 60/.test(m.text)), textOf(out.slice(mark)));
    r = await type(DRIVER, "פנוי ים");
    check("הסתיים: במקום פקודה מגיע איך לחדש", /המנוי שלך הסתיים/.test(textOf(r)) && ids(r).includes("שילמתי"), textOf(r));

    r = await tap(ADMIN, `אשר תשלום ${claimId}`);
    const toDriver = out.filter((m) => m.jid.startsWith(DRIVER)).at(-1);
    check("אישור: המנוי פעיל והנהג קיבל אישור", billing.get(DRIVER).status === "active" && /התשלום אושר/.test(toDriver?.text || ""), textOf(r));
    r = await tap(ADMIN, `אשר תשלום ${claimId}`);
    check("אישור כפול: לא מאריך שוב", /כבר אושרה/.test(textOf(r)), textOf(r));
    mark = out.length;
    await rideIn("פנימי שמש 70\nמרמה א לרמה ב");
    await sleep(100);
    check("אחרי אישור: ההתראות חוזרות", out.slice(mark).some((m) => /^פנימי שמש 70/.test(m.text)));

    r = await type(ADMIN, "שולם 0500000002 30 פייבוקס");
    check("מנהל: שולם עם סכום ואמצעי", /נרשם תשלום 30 ₪/.test(textOf(r)) && billing.get(DRIVER).lastPayment.method === "paybox", textOf(r));
    r = await type(ADMIN, "פטור 0500000002");
    check("מנהל: פטור", billing.get(DRIVER).status === "exempt", textOf(r));
    r = await type(ADMIN, "מנויים");
    check("מנהל: מנויים מציג מצב כללי", /פטור 1/.test(textOf(r)), textOf(r));

    // פניות: הנהג כותב מהאפליקציה, המנהל מקבל מהבוט ועונה בוואטסאפ, והתשובה מגיעה לנהג
    mark = out.length;
    const { ticket } = await bot.__support.fromDriver(DRIVER, { text: "לא מגיעות נסיעות מטלגרם", name: "נהג" });
    const toAdminMsg = out.slice(mark).find((m) => m.jid.startsWith(ADMIN));
    check("פנייה: מגיעה למנהל עם מספר פנייה, שם, טלפון והטקסט", toAdminMsg && new RegExp(`פנייה חדשה #${ticket.id}`).test(toAdminMsg.text) && /050-0000002/.test(toAdminMsg.text) && /לא מגיעות נסיעות מטלגרם/.test(toAdminMsg.text), textOf(out.slice(mark)));
    mark = out.length;
    r = await receive(ADMIN, { extendedTextMessage: { text: "בודק עכשיו", contextInfo: { stanzaId: `T${out.indexOf(toAdminMsg) + 1}` } } });
    const toDriverMsg = out.slice(mark).find((m) => m.jid.startsWith(DRIVER));
    check("פנייה: תשובה בציטוט מגיעה לנהג בוואטסאפ", toDriverMsg && new RegExp(`תשובה מהמנהל לפנייה #${ticket.id}`).test(toDriverMsg.text) && /בודק עכשיו/.test(toDriverMsg.text), textOf(out.slice(mark)));
    check("פנייה: המנהל מקבל אישור", /נשלחה/.test(textOf(r)), textOf(r));
    check("פנייה: התשובה שמורה גם לאפליקציה", bot.__support.driverTickets(DRIVER)[0].messages.at(-1).text === "בודק עכשיו" && bot.__support.driverUnread(DRIVER) === 1);
    r = await type(ADMIN, `ענה ${ticket.id} תוקן, תבדוק שוב`);
    check("פנייה: ענה <מספר> <תשובה>", bot.__support.driverTickets(DRIVER)[0].messages.at(-1).text === "תוקן, תבדוק שוב", textOf(r));
    r = await type(ADMIN, "פניות");
    check("פנייה: רשימת פניות פתוחות", new RegExp(`#${ticket.id}`).test(textOf(r)), textOf(r));
    r = await type(ADMIN, `סגור פנייה ${ticket.id}`);
    check("פנייה: סגירה", bot.__support.driverTickets(DRIVER)[0].status === "closed", textOf(r));
    r = await type(ADMIN, "ענה 99999 היי");
    check("פנייה: מספר שלא קיים", /אין פנייה מספר 99999/.test(textOf(r)), textOf(r));

    // סיכום שבועי בבוט
    r = await type(DRIVER, "סיכום שבועי");
    check("השבוע: סיכום קצר עם מספר הנסיעות שהגיעו", /השבוע שלך עד עכשיו/.test(textOf(r)) && /🚖 הגיעו \d+/.test(textOf(r)), textOf(r));
    r = await type(DRIVER, "בלי סיכום");
    check("בלי סיכום: כבוי", /כבוי/.test(textOf(r)));
    r = await type(DRIVER, "עם סיכום");
    check("עם סיכום: פועל", /פועל/.test(textOf(r)));

    // מסך המנויים באתר
    const get = async (route) => (await fetch(base + route, { headers: { Authorization: `Bearer ${token}` } })).json();
    let b = await get("/billing");
    check("אתר: מנויים עם הגדרות, נהגים ותשלומים", b.ok && b.settings.enabled && b.drivers.some((d) => d.phone === DRIVER && d.status === "exempt") && b.payments.length >= 2, JSON.stringify(b).slice(0, 300));
    b = await api("/billing/driver", { phone: "0500000002", action: "free" });
    check("אתר: פעולה על נהג", b.ok && b.drivers.find((d) => d.phone === DRIVER).status === "free", JSON.stringify(b).slice(0, 200));
    b = await api("/billing/settings", { price: 0.5, payPhone: "12" });
    check("אתר: הגדרה לא תקינה נדחית", b.ok === false && /לא תקין/.test(b.error), JSON.stringify(b));
    mark = out.length;
    b = await api("/billing/announce", { endDate: "2099-01-31", message: "🎁 חינם עד {תאריך}, אחר כך {מחיר} ₪" });
    check("אתר: הודעת פתיחה עם ניסיון לכולם", b.ok && b.trial.changed >= 1 && out.slice(mark).some((m) => /חינם עד 31\.01\.2099, אחר כך 25 ₪/.test(m.text)), JSON.stringify(b).slice(0, 300));
    b = await api("/billing/settings", { enabled: false });
    check("אתר: כיבוי החיוב", b.ok && b.settings.enabled === false);
  }

  // ---------- הבוט הראשי מנותק: האפליקציה ממשיכה לעבוד ----------
  {
    const G = "120363000000000001@g.us";
    const FIXES = bot.BUG_REPORT_GROUP_JID;
    const toFixes = (from) => driverOut.slice(from).filter((m) => m.jid === FIXES);
    const realMain = globalThis.__main;
    await api("/billing/settings", { enabled: true });
    globalThis.__mainUp = false;
    globalThis.__main = { user: realMain.user, async sendMessage() { throw new Error("Connection Closed"); }, async relayMessage() { throw new Error("Connection Closed"); } };
    mark = out.length;

    const app = async (method, route, body) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/app${route}`, {
        method,
        headers: { "Content-Type": "application/json", ...(appToken ? { Authorization: `Bearer ${appToken}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, ...(await res.json()) };
    };

    let from = driverOut.length;
    const asked = await app("POST", "/auth/request", { phone: "0500000002" });
    await sleep(250);
    const mine = driverOut.slice(from);
    const code = mine.at(-1)?.content.text;
    check("בלי הבוט: קוד הכניסה מגיע מהוואטסאפ של הנהג לעצמו בלבד", asked.challengeId && /^\d{6}$/.test(code || "") && mine.every((m) => m.jid === `${DRIVER}@s.whatsapp.net`), JSON.stringify({ asked, mine }));
    appToken = (await app("POST", "/auth/verify", { challengeId: asked.challengeId, code, device: "test" })).token || "";
    check("בלי הבוט: כניסה לאפליקציה", Boolean(appToken));
    const me = await app("GET", "/me");
    check("בלי הבוט: מסך הבית, והוואטסאפ של הנהג מקושר", me.status === 200 && me.whatsappLinked === true, JSON.stringify(me).slice(0, 200));

    const found = await app("POST", "/search", { command: "פנוי בב" });
    check("בלי הבוט: הפעלת חיפוש", found.status === 200 && found.search?.active, JSON.stringify(found).slice(0, 200));
    await bot.__handle(last(), { messages: [{
      key: { remoteJid: G, id: "OFF1", fromMe: false, participant: "972544440009@s.whatsapp.net" },
      pushName: "סדרן", messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: "בב חיפה 390\nרבי עקיבא להדר" },
    }] }, { isMainBot: false, driverPhone: DRIVER });
    await sleep(300);
    const ride = (await app("GET", "/rides")).rides?.find((x) => /390/.test(x.text));
    check("בלי הבוט: הנסיעה מגיעה לאפליקציה", Boolean(ride));
    from = driverOut.length;
    const claimed = await app("POST", "/rides/claim", { id: ride?.id });
    await sleep(200);
    check("בלי הבוט: ת מהאפליקציה נשלח בקבוצה", claimed.status === 200 && driverOut.slice(from).some((m) => m.jid === G), JSON.stringify(claimed).slice(0, 300));
    const stopped = await app("POST", "/search/stop", {});
    check("בלי הבוט: עצירת חיפוש", stopped.status === 200 && !stopped.search?.active);

    from = driverOut.length;
    const reported = await app("POST", "/report", { text: "בדיקה בלי הבוט" });
    check("בלי הבוט: דיווח מגיע לקבוצת התיקונים", reported.status === 200 && toFixes(from).length === 1, JSON.stringify(reported));
    from = driverOut.length;
    const asked2 = await app("POST", "/support", { text: "שאלה בלי הבוט" });
    check("בלי הבוט: פנייה למנהל מגיעה לקבוצת התיקונים", asked2.status === 200 && asked2.delivered && toFixes(from).some((m) => /שאלה בלי הבוט/.test(m.content.text)), JSON.stringify(asked2).slice(0, 200));
    from = driverOut.length;
    const paid = await app("POST", "/billing/paid", {});
    check("בלי הבוט: שילמתי מגיע לקבוצת התיקונים", paid.status === 200 && toFixes(from).some((m) => /תשלום לאישור/.test(m.content.text)), JSON.stringify(paid).slice(0, 200));

    // נהג שלא חבר בקבוצה נדחה, ועוברים לבא בתור
    let refusedSends = 0;
    const stranger = { async sendMessage() { refusedSends++; throw new Error("forbidden"); } };
    from = driverOut.length;
    check("התראה: מי שלא חבר בקבוצה נדחה, והבא בתור שולח", (await bot.sendBugReportToGroup(stranger, "בדיקה")) && refusedSends === 1 && toFixes(from).length === 1);
    check("בלי הבוט: האפליקציה יודעת שהוא מנותק", me.botOnline === false && asked.selfChat === true);
    from = driverOut.length;
    await bot.offerAppWhileBotDown(new Date("2026-12-27T12:00:00+02:00"));
    check("בלי הבוט: מי שיש לו אפליקציה לא מקבל הפניה להורדה", driverOut.length === from);
    const linkedNow = await app("POST", "/whatsapp", { fresh: true });
    check("חיבור מהאפליקציה: נהג מחובר לא מנותק ולא מקבל קוד", linkedNow.link?.state === "connected" && !linkedNow.link.code, JSON.stringify(linkedNow));
    check("בלי הבוט: שום דבר לא נשלח דרכו", out.length === mark);

    globalThis.__main = realMain;
    globalThis.__mainUp = true;
    await api("/billing/settings", { enabled: false });
  }

  // ---------- ניתוק מהטלפון ----------
  mark = out.length;
  last().ev.emit("connection.update", { connection: "close", lastDisconnect: { error: { output: { statusCode: 401 } } } });
  await sleep(200);
  r = out.slice(mark);
  check("401 אמיתי: הודעה עם כפתור חיבור", /הוסר/.test(textOf(r)) && ids(r).includes("חבר אותי"));
  mark = out.length;
  await bot.handleDriverStatusChange(DRIVER, { status: "logged_out" });
  check("401: אין הודעה חוזרת אחרי הפעלה מחדש", out.length === mark);

  // ---------- חיבור הוואטסאפ מתוך האפליקציה ----------
  {
    const link = async (method, body) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/app/whatsapp`, {
        method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${appToken}` }, body: body ? JSON.stringify(body) : undefined,
      });
      return (await res.json()).link;
    };
    const until = async (test) => { let l; for (let i = 0; i < 60; i++) { l = await link("GET"); if (test(l)) break; await sleep(100); } return l; };
    globalThis.__mainUp = false; // גם כשהבוט הראשי מנותק
    mark = out.length;
    check("חיבור מהאפליקציה: רואים שהוואטסאפ נותק", (await link("GET")).state === "logged_out");
    globalThis.__pairingRefuse = { code: 429 };
    await link("POST", {});
    let l = await until((x) => x.state !== "starting");
    check("חיבור מהאפליקציה: סירוב של וואטסאפ מוצג לנהג", !l.code && Boolean(l.error), JSON.stringify(l));
    globalThis.__pairingRefuse = null;
    await link("POST", {});
    l = await until((x) => x.state !== "starting");
    check("חיבור מהאפליקציה: אחרי סירוב מחכים כמה דקות", !l.code && /לחכות \d+ דקות/.test(l.error), JSON.stringify(l));
    const realNow = Date.now;
    Date.now = () => realNow() + 6 * 60 * 1000;
    l = await link("POST", {});
    check("חיבור מהאפליקציה: התשובה מיידית, הקוד ברקע", l.state === "starting", JSON.stringify(l));
    l = await until((x) => x.code);
    check("חיבור מהאפליקציה: הקוד מוצג", /^ABCD\d{4}$/.test(l.code || ""), JSON.stringify(l));
    const shown = l.code;
    check("חיבור מהאפליקציה: לחיצה נוספת לא מבטלת קוד חי", (await link("POST", {})).code === shown);
    await pairSuccess(DRIVER);
    l = await until((x) => x.state === "connected");
    check("חיבור מהאפליקציה: מחובר", l.state === "connected", JSON.stringify(l));
    check("חיבור מהאפליקציה: הקוד לא נשלח בוואטסאפ", out.length === mark);
    Date.now = realNow;

    // ---------- חיפוש שזז עם הנהג: ירושלים, ואז ביתר, בלי להפעיל שוב ----------
    {
      const app = async (method, route, body) => {
        const res = await fetch(`http://127.0.0.1:${port}/api/app${route}`, {
          method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${appToken}` }, body: body ? JSON.stringify(body) : undefined,
        });
        return { status: res.status, ...(await res.json()) };
      };
      globalThis.__mainUp = true;
      um.stopUserSearch(DRIVER);
      check("מיקום בלי חיפוש שזז: לא נשמר, והטלפון מפסיק לשלוח", (await app("POST", "/location", { lat: 31.7, lng: 35.1 })).live === false);
      const started = await app("POST", "/search", { command: "סביבי בזמן אמת 31.82100,35.18600 5" });
      check("זז איתי: מתחיל בירושלים", started.search?.searches?.[0]?.live === true && started.search.searches[0].place === "ירושלים", JSON.stringify(started));
      check("זז איתי: האפליקציה יודעת לשלוח מיקום", (await app("GET", "/events?after=1&wait=0")).live === true && (await app("GET", "/me")).features.liveSearch === true);
      const dsock = last();
      const ride = (id, text) => bot.__handle(dsock, { messages: [{
        key: { remoteJid: "120363000000000001@g.us", id, fromMe: false, participant: "972544440001@s.whatsapp.net" },
        pushName: "סדרן", messageTimestamp: Math.floor(Date.now() / 1000), message: { conversation: text },
      }] }, { isMainBot: false, driverPhone: DRIVER });
      const arrived = async (n) => {
        const from = out.length;
        await ride(`LIVEA${n}`, `ים שמש 20${n}`);
        await ride(`LIVEB${n}`, `ביתר בב 15${n}`);
        await sleep(200);
        const text = textOf(out.slice(from).filter((m) => m.jid.startsWith(DRIVER)));
        return [/ים שמש 20/.test(text), /ביתר בב 15/.test(text)];
      };
      check("זז איתי: בירושלים מגיעה ירושלים ולא ביתר", String(await arrived(1)) === "true,false");
      const before = out.length;
      const jump = await app("POST", "/location", { lat: 31.6975, lng: 35.1165, accuracy: 20, ageMs: 0 });
      check("זז איתי: קפיצה של 15 ק\"מ בשנייה לא מתקבלת", jump.used === false && jump.place === "ירושלים", JSON.stringify(jump));
      // 10 דקות נסיעה מאז המיקום הקודם
      const state = um.getUserSearch(DRIVER);
      um.setUserSearch(DRIVER, { ...state, searches: state.searches.map((x) => ({ ...x, locatedAt: Date.now() - 10 * 60 * 1000 })) });
      const moved = await app("POST", "/location", { lat: 31.6975, lng: 35.1165, accuracy: 20, ageMs: 1000 });
      check("זז איתי: המיקום עבר לביתר, בלי הודעה בוואטסאפ", moved.used === true && moved.place === "ביתר עילית" && out.length === before, JSON.stringify(moved));
      check("זז איתי: בביתר מגיעה ביתר ולא ירושלים", String(await arrived(2)) === "false,true");
      check("מיקום לא תקין נדחה", (await app("POST", "/location", { lat: "x", lng: 35 })).status === 400);
      const lostFrom = out.length;
      await bot.checkLiveLocations(Date.now() + 10 * 60 * 1000);
      check("זז איתי: 10 דקות בלי מיקום, עוד בלי הודעה", out.length === lostFrom);
      await bot.checkLiveLocations(Date.now() + 16 * 60 * 1000);
      await bot.checkLiveLocations(Date.now() + 17 * 60 * 1000);
      check("זז איתי: המיקום נעצר, הודעה אחת לנהג", (textOf(out.slice(lostFrom)).match(/הפסיק להתעדכן/g) || []).length === 1, textOf(out.slice(lostFrom)));
      um.stopUserSearch(DRIVER);

      // ---------- אותה נסיעה בטלגרם ובוואטסאפ: התראה אחת, שתי דרכי תפיסה ----------
      const tm = await import(pathToFileURL(path.join(tmp, "telegram-manager.js")).href);
      bot.__connectTelegram();
      await app("POST", "/search", { command: "פנוי שמש" });
      let tgNo = 900;
      const fromTelegram = (text, ticket) => tm.__tgTest.handleIncomingTelegramMessage({}, DRIVER, {
        id: ++tgNo, text, message: text, date: Math.floor(Date.now() / 1000), peerId: { channelId: 777000 }, chatId: -100777000,
        getChat: async () => ({ id: 777000, title: "ערוץ נסיעות" }),
        getSender: async () => ({ firstName: "דרייבוט", bot: true }),
        ...(ticket ? { replyMarkup: { rows: [{ buttons: [{ text: "בקשת הנסיעה", url: `https://t.me/prod_drivebot?start=t-${ticket}-tgtg11` }] }] } } : {}),
      });
      const waText = (text, ticket) => `${text}\n*ווצאפ* ☚ wa.me/972552732722?text=ת+${ticket}+gd66wp\n*טלגרם* ☚ t.me/prod_drivebot?start=t-${ticket}-gd66wp`;
      const alertsSince = (n) => out.slice(n).filter((m) => m.jid.startsWith(DRIVER) && /שמש/.test(m.text) && !/הגיעה גם/.test(m.text)).length;
      const secondSince = (n) => out.slice(n).filter((m) => m.jid.startsWith(DRIVER) && /הגיעה גם/.test(m.text));
      const newest = async () => (await app("GET", "/rides")).rides[0];

      let n = out.length;
      await fromTelegram("שמש בב 210\nריש לקיש ◂ סדרן", "908172129");
      await ride("BOTH1", waText("שמש בב 210\nלר עקיבא, יציאה מריש לקיש", "908172129"));
      await sleep(150);
      let both = await newest();
      check("גם וגם: טלגרם ואז וואטסאפ, התראה אחת", alertsSince(n) === 1, textOf(out.slice(n)));
      check("גם וגם: לנסיעה שני מקורות ושני קישורים", both.source === "telegram" && both.also?.source === "whatsapp" && /908172129-tgtg11/.test(both.claimLink) && /908172129\+gd66wp/.test(both.also.claimLink), JSON.stringify(both));
      check("גם וגם: בלי מזהים פנימיים באפליקציה", !("alertId" in both.also) && !("chatJid" in both.also));
      let second = secondSince(n);
      check("גם וגם בוואטסאפ: הודעה אחת עם שני כפתורים", second.length === 1 && /גם בוואטסאפ/.test(second[0].text) && second[0].buttons.map((b) => b.p.display_text).join("|") === "🟢 ת בוואטסאפ|✈️ ת בטלגרם", JSON.stringify(second));
      const tgBefore = tgCalls;
      let sentFrom = driverOut.length;
      let claimed = await app("POST", "/rides/claim", { id: both.id, source: "whatsapp" });
      check("גם וגם: תפיסה בוואטסאפ יוצאת רק לבוט של דרייבוט", claimed.ok && driverOut.length === sentFrom + 1 && driverOut.at(-1).jid === "972552732722@s.whatsapp.net" && /908172129/.test(driverOut.at(-1).content.text) && tgCalls === tgBefore, JSON.stringify([claimed, driverOut.slice(sentFrom)]));
      check("גם וגם: אחרי הבקשה המקור שנבחר הוא הראשי", claimed.ride?.source === "whatsapp" && claimed.ride.also.source === "telegram" && claimed.ride.status === "requested", JSON.stringify(claimed));
      const twins = [...new Set(bot.__alerts.values())].filter((v) => /שמש בב 210/.test(v.rawText));
      check("גם וגם: שתי הדרכים נעולות אחרי בקשה", twins.length === 2 && twins.every((v) => v.claimed), String(twins.length));

      n = out.length;
      await ride("BOTH2", "שמש בב 220\nנחל לכיש לבקש פה 0544440001");
      await fromTelegram("שמש בב 220\nנחל לכיש\nהמובילים שירות מעולה ◂ סדרן");
      both = await newest();
      check("גם וגם: וואטסאפ ואז טלגרם עם פרסום בסוף", alertsSince(n) === 1 && both.source === "whatsapp" && both.also?.source === "telegram", JSON.stringify(both));
      tgOk = true;
      sentFrom = driverOut.length;
      claimed = await app("POST", "/rides/claim", { id: both.id, source: "telegram" });
      check("גם וגם: תפיסה בטלגרם לא שולחת כלום בוואטסאפ", claimed.ok && tgCalls === tgBefore + 1 && driverOut.length === sentFrom, JSON.stringify(claimed));

      n = out.length;
      await Promise.all([fromTelegram("שמש בב 230\nנחל שורק", "908172555"), ride("BOTH3", waText("שמש בב 230\nנחל שורק", "908172555"))]);
      await sleep(200);
      both = await newest();
      check("גם וגם: הגיעו באותו רגע", alertsSince(n) === 1 && new Set([both.source, both.also?.source]).size === 2 && Boolean(both.also), JSON.stringify(both));

      // תפיסה מתוך ההודעה בוואטסאפ, בכל אחד מהכפתורים, ובהקלדה עם ציטוט
      const both4 = async (price, ticket) => {
        n = out.length;
        await fromTelegram(`שמש בב ${price}\nנחל ערוגות`, ticket);
        await ride(`WABOTH${price}`, waText(`שמש בב ${price}\nנחל ערוגות`, ticket));
        await sleep(150);
        return secondSince(n)[0];
      };
      second = await both4(310, "908173101");
      sentFrom = driverOut.length;
      let calls = tgCalls;
      await tap(DRIVER, second.buttons[0].p.id);
      check("גם וגם בוואטסאפ: הכפתור הירוק מבקש רק בוואטסאפ", driverOut.length === sentFrom + 1 && /908173101/.test(driverOut.at(-1).content.text) && tgCalls === calls && (await newest()).source === "whatsapp" && (await newest()).status === "requested");
      const again = textOf(await tap(DRIVER, second.buttons[1].p.id));
      check("גם וגם בוואטסאפ: לחיצה על השני אחר כך לא שולחת שוב", /כבר נשלחה/.test(again) && tgCalls === calls && driverOut.length === sentFrom + 1, again);
      second = await both4(320, "908173202");
      sentFrom = driverOut.length;
      calls = tgCalls;
      await tap(DRIVER, second.buttons[1].p.id);
      check("גם וגם בוואטסאפ: הכפתור הכחול מבקש רק בטלגרם", tgCalls === calls + 1 && driverOut.length === sentFrom && (await newest()).source === "telegram");
      second = await both4(330, "908173303");
      sentFrom = driverOut.length;
      calls = tgCalls;
      await receive(DRIVER, { extendedTextMessage: { text: "ת", contextInfo: { stanzaId: second.id, participant: "972500000099@s.whatsapp.net" } } });
      check("גם וגם בוואטסאפ: ת בציטוט להודעה = המקור השני", driverOut.length === sentFrom + 1 && tgCalls === calls);
      globalThis.__mainUp = false;
      globalThis.__uniqueIds = true;
      check("גם וגם בוואטסאפ: כשהבוט הראשי מנותק אין הודעה, ובאפליקציה יש", !(await both4(340, "908173404")) && Boolean((await newest()).also));
      globalThis.__mainUp = true;
      globalThis.__uniqueIds = false;

      n = out.length;
      await fromTelegram("שמש בב 240\nנחל שורק", "908172666");
      await ride("BOTH4", waText("שמש בב 250\nנחל שורק", "908172666"));
      await sleep(150);
      check("גם וגם: מחיר חדש עדיין מגיע", alertsSince(n) === 2, textOf(out.slice(n)));

      check("גם וגם: כיבוי בהגדרות", (await app("POST", "/filters", { mergeSources: false })).filters.mergeSources === false);
      n = out.length;
      await fromTelegram("שמש בב 260\nנחל רביבים", "908172777");
      await ride("BOTH5", waText("שמש בב 260\nנחל רביבים", "908172777"));
      await sleep(150);
      check("גם וגם: כבוי = כל אחת בנפרד", alertsSince(n) === 2 && !secondSince(n).length && !(await newest()).also, textOf(out.slice(n)));
      await app("POST", "/filters", { mergeSources: true });
      um.stopUserSearch(DRIVER);
      globalThis.__mainUp = false;
    }

    // הבוט מנותק ולנהג אין אפליקציה: קישור להורדה, רק אליו, ולא בשבת
    await fetch(`http://127.0.0.1:${port}/api/app/logout`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${appToken}` }, body: "{}" });
    const from = driverOut.length;
    await bot.offerAppWhileBotDown(new Date("2026-12-26T12:00:00+02:00"));
    check("הבוט מנותק בשבת: לא שולחים לנהגים", driverOut.length === from);
    await bot.offerAppWhileBotDown(new Date("2026-12-27T12:00:00+02:00"));
    const offers = driverOut.slice(from);
    check("הבוט מנותק: נהג בלי אפליקציה מקבל קישור, לעצמו בלבד", offers.length === 1 && offers[0].jid === `${DRIVER}@s.whatsapp.net` && /nahagim\.apk/.test(offers[0].content.text), JSON.stringify(offers));
    globalThis.__mainUp = true;
  }

  // ---------- ניתוק יזום וארכיון ----------
  um.approveUser(SECOND, "שני");
  for (let i = 0; i < 8; i++) {
    const dir = path.join(tmp, "auth", "sessions", SECOND);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "creds.json"), JSON.stringify({ me: { id: `${SECOND}:1@s.whatsapp.net` }, account: {} }));
    const had = archives();
    await tap(SECOND, "נתק וואטסאפ");
    const now = archives();
    if (now.length !== had.length + 1 || !had.every((a) => now.includes(a))) {
      check("ארכיון לא מוחק", false, `סבב ${i}`);
      break;
    }
    await sleep(5);
  }
  check("ארכיון: שום חיבור קודם לא נמחק", archives().length >= before + 8);
} catch (e) {
  check("הרצת הבדיקה", false, e.stack);
}

console.log = realLog;
try { const sm = await import(pathToFileURL(path.join(tmp, "session-manager.js")).href); await sm.shutdownAllSockets(); } catch (e) {}
process.chdir(cwd);
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
console.log(failed ? `\n❌ ${failed} בדיקות נכשלו` : "\n✅ כל בדיקות המסלול המלא עברו");
process.exit(failed ? 1 : 0);

// support-tickets.js - פניות של נהגים למנהל, עם מספר פנייה.
// הנהג כותב מהאפליקציה. המנהל מקבל בוואטסאפ מהבוט ובאתר, ועונה משם.
// התשובה מגיעה לנהג באפליקציה ובוואטסאפ. אפשר להמשיך באותה פנייה עד שהיא נסגרת.
// המודול לא מכיר את וואטסאפ: ההודעות נשלחות דרך notifyAdmin / notifyDriver שמוזרקות.
import fs from "node:fs";
import path from "node:path";

export const LIMITS = { maxText: 1500, maxMessages: 200, maxTickets: 3000, perHour: 20 };

export class SupportError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createSupport({
  file,
  now = Date.now,
  onError = console.error,
  // (ticket, message) -> הודעה למנהל (וואטסאפ). מחזיר את מזהה ההודעה שנשלחה, לתשובה בציטוט
  notifyAdmin = async () => null,
  // (ticket, message) -> התשובה לנהג בוואטסאפ
  notifyDriver = async () => false,
  onChange = () => {},
} = {}) {
  const state = load();

  function load() {
    try {
      if (file && fs.existsSync(file)) {
        const data = JSON.parse(fs.readFileSync(file, "utf8"));
        return { tickets: data.tickets || [], seq: data.seq || 1000, adminMsgs: data.adminMsgs || {} };
      }
    } catch (err) {
      onError(err);
    }
    return { tickets: [], seq: 1000, adminMsgs: {} };
  }

  let timer = null;
  function save() {
    if (!file || timer) return;
    timer = setTimeout(flush, 1000);
    timer.unref?.();
  }
  function flush() {
    clearTimeout(timer);
    timer = null;
    if (!file) return;
    try {
      state.tickets = state.tickets.slice(-LIMITS.maxTickets);
      const ids = new Set(state.tickets.map((t) => t.id));
      for (const [msg, id] of Object.entries(state.adminMsgs)) if (!ids.has(id)) delete state.adminMsgs[msg];
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(state));
      fs.renameSync(`${file}.tmp`, file);
    } catch (err) {
      onError(err);
    }
  }
  const changed = (ticket) => {
    save();
    try {
      onChange(ticket);
    } catch (err) {
      onError(err);
    }
  };

  function cleanText(text) {
    const body = String(text ?? "").replace(/\r\n/g, "\n").trim();
    if (body.length < 2) throw new SupportError(400, "כתוב את ההודעה");
    if (body.length > LIMITS.maxText) throw new SupportError(400, `עד ${LIMITS.maxText} תווים`);
    return body;
  }

  const find = (id) => state.tickets.find((t) => t.id === Number(id)) || null;
  function mine(phone, id) {
    const t = find(id);
    if (!t || t.phone !== phone) throw new SupportError(404, "הפנייה לא נמצאה");
    return t;
  }

  // מה הנהג רואה: הפנייה וכל ההודעות. unread = תשובות מהמנהל שעוד לא ראה
  const forDriver = (t) => ({
    id: t.id, status: t.status, createdAt: t.createdAt, updatedAt: t.updatedAt,
    subject: t.messages[0]?.text.split("\n")[0].slice(0, 60) || "",
    messages: t.messages.map(({ from, text, at }) => ({ from, text, at })),
    unread: t.messages.slice(t.driverSeen || 0).filter((m) => m.from === "admin").length,
  });
  const forAdmin = (t) => ({
    id: t.id, phone: t.phone, name: t.name, status: t.status, createdAt: t.createdAt, updatedAt: t.updatedAt,
    messages: t.messages.map(({ from, text, at, via }) => ({ from, text, at, via: via || "" })),
    unread: t.messages.slice(t.adminSeen || 0).filter((m) => m.from === "driver").length,
    appVersion: t.appVersion || "",
  });

  function checkRate(phone) {
    const hourAgo = now() - 60 * 60 * 1000;
    const recent = state.tickets.filter((t) => t.phone === phone).flatMap((t) => t.messages).filter((m) => m.from === "driver" && m.at > hourAgo).length;
    if (recent >= LIMITS.perHour) throw new SupportError(429, "שלחת הרבה הודעות בשעה האחרונה. נסה שוב מאוחר יותר.");
  }

  async function tellAdmin(t, message) {
    try {
      const msgId = await notifyAdmin(forAdmin(t), message);
      if (msgId) {
        state.adminMsgs[String(msgId)] = t.id;
        save();
      }
      return Boolean(msgId);
    } catch (err) {
      onError(err);
      return false;
    }
  }

  /** פנייה חדשה, או הודעה נוספת בפנייה קיימת (id). פנייה סגורה נפתחת שוב */
  async function fromDriver(phone, { text, id, name = "", appVersion = "" } = {}) {
    const body = cleanText(text);
    checkRate(phone);
    let t;
    if (id) {
      t = mine(phone, id);
      t.status = "open";
    } else {
      state.seq += 1;
      t = { id: state.seq, phone, name: String(name || "").slice(0, 60), status: "open", createdAt: now(), updatedAt: now(), messages: [] };
      state.tickets.push(t);
    }
    if (appVersion) t.appVersion = String(appVersion).slice(0, 20);
    const message = { from: "driver", text: body, at: now(), via: "app" };
    t.messages.push(message);
    t.messages = t.messages.slice(-LIMITS.maxMessages);
    t.updatedAt = now();
    t.driverSeen = t.messages.length;
    changed(t);
    const delivered = await tellAdmin(t, message);
    return { ticket: forDriver(t), delivered };
  }

  /** תשובה של המנהל (מהאתר או מוואטסאפ). נשלחת לנהג גם בוואטסאפ */
  async function reply(id, text, { via = "site", close = false } = {}) {
    const t = find(id);
    if (!t) throw new SupportError(404, `אין פנייה מספר ${id}`);
    const body = cleanText(text);
    const message = { from: "admin", text: body, at: now(), via };
    t.messages.push(message);
    t.messages = t.messages.slice(-LIMITS.maxMessages);
    t.status = close ? "closed" : "answered";
    t.updatedAt = now();
    t.adminSeen = t.messages.length;
    changed(t);
    let whatsapp = false;
    try {
      whatsapp = Boolean(await notifyDriver(forAdmin(t), message));
    } catch (err) {
      onError(err);
    }
    return { ticket: forAdmin(t), whatsapp };
  }

  function setStatus(id, status) {
    const t = find(id);
    if (!t) throw new SupportError(404, `אין פנייה מספר ${id}`);
    if (!["open", "answered", "closed"].includes(status)) throw new SupportError(400, "מצב לא תקין");
    t.status = status;
    t.updatedAt = now();
    changed(t);
    return forAdmin(t);
  }

  function seenByDriver(phone, id) {
    const t = mine(phone, id);
    t.driverSeen = t.messages.length;
    save();
    return forDriver(t);
  }
  function seenByAdmin(id) {
    const t = find(id);
    if (!t) throw new SupportError(404, `אין פנייה מספר ${id}`);
    t.adminSeen = t.messages.length;
    save();
    return forAdmin(t);
  }

  const driverTickets = (phone) => state.tickets.filter((t) => t.phone === phone).slice(-30).reverse().map(forDriver);
  const driverUnread = (phone) => driverTickets(phone).reduce((n, t) => n + t.unread, 0);
  function adminTickets({ status = "", phone = "" } = {}) {
    return state.tickets
      .filter((t) => (!status || t.status === status) && (!phone || t.phone === phone))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 300)
      .map(forAdmin);
  }
  const adminUnread = () => state.tickets.reduce((n, t) => n + forAdmin(t).unread, 0);
  // תשובה בציטוט להודעה שהבוט שלח למנהל
  const ticketForAdminMessage = (msgId) => (msgId && state.adminMsgs[String(msgId)]) || null;

  return {
    fromDriver, reply, setStatus, seenByDriver, seenByAdmin,
    driverTickets, driverUnread, adminTickets, adminUnread, ticketForAdminMessage,
    get: (id) => (find(id) ? forAdmin(find(id)) : null),
    flush,
  };
}

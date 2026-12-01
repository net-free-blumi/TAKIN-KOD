// bot-texts.js - עריכת הבוט מאתר הניהול: שורות טקסט, שמות כפתורים, ושורות התפריטים (שם, תיאור, סדר והסתרה).
//
// השינויים נשמרים בקובץ (bot-texts.json) ומוחלים ברגע השליחה (sendCard), כך שהם חלים על כל מסך בבוט.
// שורת טקסט מוחלפת רק כשהיא זהה לגמרי לשורה המקורית, ולכן שורות עם נתונים משתנים (שם, קוד) לא נערכות.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FILE = process.env.BOT_TEXTS_FILE || path.join(__dirname, "bot-texts.json");
const MAX_TEXT = 1000;
const MAX_ENTRIES = 1000;

const EMPTY = () => ({ lines: {}, buttons: {}, rows: {}, order: {}, hidden: [], hiddenButtons: [], disabledCommands: [], disabledReply: "" });

// פקודה -> מילים שהנהג כותב / מזהי כפתורים. נרשם מ-bot-ui.js (כאן אין תלות בו)
let commandWords = [];
let lockedCommands = new Set();
export function registerCommands(list) {
  commandWords = list
    .flatMap((c) => c.words.map((w) => [String(w).trim().toLowerCase().replace(/\s+/g, " "), c.key]))
    .filter(([w]) => w)
    .sort((a, b) => b[0].length - a[0].length);
  lockedCommands = new Set(list.filter((c) => c.locked).map((c) => c.key));
}
// "שלח הפצה 2" -> publishSend. רק התאמה מלאה, או המילה ואחריה רווח (פקודה עם מספר)
export function commandKeyOf(text) {
  const t = String(text || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!t) return null;
  for (const [w, key] of commandWords) if (t === w || t.startsWith(w + " ")) return key;
  return null;
}
export function isCommandDisabled(text, texts = state) {
  if (!texts.disabledCommands?.length) return false;
  const key = commandKeyOf(text);
  return Boolean(key && texts.disabledCommands.includes(key));
}
export function disabledReplyText() {
  return state.disabledReply || "⛔ האפשרות הזו כבויה כרגע.\nלכל השאר - כתוב *תפריט*.";
}
let state = load();

function load() {
  try {
    return clean(JSON.parse(fs.readFileSync(FILE, "utf8")));
  } catch {
    return EMPTY();
  }
}

const str = (v, max = MAX_TEXT) => (typeof v === "string" ? v.slice(0, max) : null);

// רק מה שצריך, בגדלים סבירים. מה שלא תקין נזרק בשקט
function clean(raw) {
  const out = EMPTY();
  if (!raw || typeof raw !== "object") return out;
  for (const [from, to] of Object.entries(raw.lines || {}).slice(0, MAX_ENTRIES)) {
    if (str(from) && str(to) !== null && from !== to) out.lines[from] = str(to);
  }
  for (const [from, to] of Object.entries(raw.buttons || {}).slice(0, MAX_ENTRIES)) {
    const label = str(to, 24)?.trim();
    if (str(from, 60) && label && from !== label) out.buttons[from] = label;
  }
  for (const [id, r] of Object.entries(raw.rows || {}).slice(0, MAX_ENTRIES)) {
    if (!str(id, 200) || !r || typeof r !== "object") continue;
    const row = {};
    const title = str(r.title, 24)?.trim();
    const description = str(r.description, 72);
    if (title) row.title = title;
    if (description !== null) row.description = description.trim();
    if (Object.keys(row).length) out.rows[id] = row;
  }
  for (const [title, ids] of Object.entries(raw.order || {}).slice(0, 200)) {
    if (str(title, 100) && Array.isArray(ids)) out.order[title] = ids.filter((id) => str(id, 200)).slice(0, 10);
  }
  if (Array.isArray(raw.hidden)) out.hidden = [...new Set(raw.hidden.filter((id) => str(id, 200)))].slice(0, 200);
  if (Array.isArray(raw.hiddenButtons)) out.hiddenButtons = [...new Set(raw.hiddenButtons.filter((t) => str(t, 60)))].slice(0, 200);
  if (Array.isArray(raw.disabledCommands)) out.disabledCommands = [...new Set(raw.disabledCommands.filter((k) => str(k, 40) && !lockedCommands.has(k)))].slice(0, 100);
  if (str(raw.disabledReply, 300)) out.disabledReply = raw.disabledReply.trim().slice(0, 300);
  return out;
}

export function getBotTexts() {
  return JSON.parse(JSON.stringify(state));
}

export function saveBotTexts(next) {
  const cleaned = clean(next);
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(cleaned, null, 2));
  fs.renameSync(tmp, FILE);
  state = cleaned;
  return getBotTexts();
}

// הכרטיס כפי שהנהג יראה אותו אחרי העריכות. לא משנה את המקור
export function applyBotTexts(card, texts = state) {
  if (!card || typeof card !== "object") return card;
  const has = (o) => o && Object.keys(o).length;
  if (!has(texts.lines) && !has(texts.buttons) && !has(texts.rows) && !has(texts.order) && !texts.hidden?.length && !texts.hiddenButtons?.length && !texts.disabledCommands?.length) return card;
  // כפתור שנמחק, או כפתור/שורה של פקודה כבויה - לא מוצגים בשום מסך
  const off = (id) => Boolean(id && texts.disabledCommands?.length && isCommandDisabled(id, texts));
  const hiddenBtn = new Set(texts.hiddenButtons || []);
  const out = { ...card };
  if (typeof card.text === "string" && has(texts.lines)) {
    out.text = card.text
      .split("\n")
      .flatMap((line) => (Object.hasOwn(texts.lines, line) ? (texts.lines[line] === "" ? [] : [texts.lines[line]]) : [line]))
      .join("\n");
  }
  if (Array.isArray(card.buttons)) {
    out.buttons = card.buttons
      .filter((b) => !(b?.text && hiddenBtn.has(b.text)) && !(!b?.url && off(b?.say || b?.id)))
      .map((b) => (b?.text && texts.buttons?.[b.text] ? { ...b, text: texts.buttons[b.text] } : b));
  }
  if (card.menu?.sections) {
    const hidden = new Set(texts.hidden || []);
    out.menu = {
      ...card.menu,
      label: texts.buttons?.[card.menu.label] || card.menu.label,
      sections: card.menu.sections
        .map((sec) => {
          const order = texts.order?.[sec.title] || [];
          const rank = (id) => (order.includes(id) ? order.indexOf(id) : order.length + 1);
          const rows = sec.rows
            .filter((r) => !hidden.has(r.id) && !off(r.id))
            .map((r, i) => ({ r: { ...r, ...(texts.rows?.[r.id] || {}) }, i }))
            .sort((a, b) => rank(a.r.id) - rank(b.r.id) || a.i - b.i)
            .map((x) => x.r);
          return { ...sec, rows };
        })
        .filter((sec) => sec.rows.length),
    };
    if (!out.menu.sections.length) delete out.menu;
  }
  return out;
}

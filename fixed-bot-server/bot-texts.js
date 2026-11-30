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

const EMPTY = () => ({ lines: {}, buttons: {}, rows: {}, order: {}, hidden: [] });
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
  if (!has(texts.lines) && !has(texts.buttons) && !has(texts.rows) && !has(texts.order) && !texts.hidden?.length) return card;
  const out = { ...card };
  if (typeof card.text === "string" && has(texts.lines)) {
    out.text = card.text
      .split("\n")
      .flatMap((line) => (Object.hasOwn(texts.lines, line) ? (texts.lines[line] === "" ? [] : [texts.lines[line]]) : [line]))
      .join("\n");
  }
  if (Array.isArray(card.buttons)) {
    out.buttons = card.buttons.map((b) => (b?.text && texts.buttons?.[b.text] ? { ...b, text: texts.buttons[b.text] } : b));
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
            .filter((r) => !hidden.has(r.id))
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

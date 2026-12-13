// ride-publisher.js - הפצת נסיעה של נהג לקבוצות שלו, מהוואטסאפ המקושר שלו.
//
// - שולח קבוצה אחרי קבוצה, עם הפסקה אקראית ביניהן (פחות סיכון לחסימה בוואטסאפ).
// - תשובה בציטוט על הנסיעה באחת הקבוצות עוצרת את השליחה לשאר הקבוצות. תשובה רגילה לא.
// - כל מבקש מגיע לנהג בהודעה נפרדת, גם אחרי העצירה. "המשך" שולח רק לקבוצות שעוד לא קיבלו.
// - רשימות הפצה: "הפצה", "הפצה ב", "הפצה ג". נבנות באפליקציה, בבוט, או מרשימה בוואטסאפ באותו שם.
//
// המודול לא מכיר את Baileys או את הבוט: הכול מוזרק (getSock, notify), כדי שאפשר לבדוק אותו בלי וואטסאפ.
import fs from "node:fs";
import path from "node:path";

// עד 10 רשימות. בוואטסאפ: "הפצה", "הפצה ב" ... "הפצה י"
export const LIST_LETTERS = "אבגדהוזחטי";
export const LIST_NAMES = [...LIST_LETTERS].map((l, i) => (i === 0 ? "הפצה" : `הפצה ${l}`));
// "ב" -> 2. בלי אות -> 1
export const listNoForLetter = (letter) => (letter ? LIST_LETTERS.indexOf(letter) + 1 : 1);
const validListNo = (no) => Number.isInteger(Number(no)) && Number(no) >= 1 && Number(no) <= LIST_NAMES.length;
export const LIMITS = {
  maxGroups: 50, // בכל רשימה (בכל המהירויות)
  publishesPerHour: 6, // הפצות חדשות לנהג בשעה ("המשך" לא נספר)
  minGapMs: 8000,
  maxGapMs: 15000,
  maxText: 1000,
  jobTtlMs: 3 * 60 * 60 * 1000, // אחרי 3 שעות כבר לא מזהים תשובות על הנסיעה
  maxRequesters: 30,
  syncDebounceMs: 20000,
  unquotedWindowMs: 60 * 1000, // "ת 4" בלי ציטוט (בקבוצה או בפרטי): רק בדקה שאחרי ההודעה שלך, בלי הודעה באמצע
};

const JOB_STATES = new Set(["sending", "stopped", "done", "paused"]);

// מהירות הפצה. "רגיל" לוקח את LIMITS (כמו תמיד). השאר: יותר קבוצות ופחות הפסקה, יותר סיכון שוואטסאפ יחסום
export const SPEEDS = {
  normal: { label: "רגיל", note: "עד 50 קבוצות, הפסקה של 8–15 שניות בין קבוצה לקבוצה. הכי בטוח למספר שלך." },
  fast: { label: "מהיר", maxGroups: 50, minGapMs: 3000, maxGapMs: 6000, note: "⚠️ עד 50 קבוצות, 3–6 שניות בין קבוצות. יותר סיכון שוואטסאפ יחסום את המספר." },
  turbo: { label: "טורבו", maxGroups: 50, minGapMs: 700, maxGapMs: 1500, note: "⚠️ עד 50 קבוצות, כמעט בלי הפסקה. הסיכון לחסימה הכי גבוה, על אחריותך." },
};

// "הפצה" -> 1, "הפצה ב" / "הפצה ב'" -> 2, "הפצה ג" -> 3. כל שם אחר -> 0
export function listNoForName(name) {
  const clean = String(name || "")
    .replace(/[‎‏"'`׳״]/g, "")
    .replace(/[^֐-׿\s0-9a-zA-Z]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const i = LIST_NAMES.indexOf(clean);
  return i >= 0 ? i + 1 : 0;
}

// מזהה ההודעה שמצוטטת, מכל סוג הודעה (טקסט, תמונה, כפתור...)
export function quotedIdOf(message) {
  if (!message || typeof message !== "object") return null;
  for (const value of Object.values(message)) {
    const ctx = value && typeof value === "object" ? value.contextInfo : null;
    if (ctx?.stanzaId) return String(ctx.stanzaId);
    // הודעות עטופות (נעלמות / צפייה חד פעמית)
    if (value?.message) {
      const inner = quotedIdOf(value.message);
      if (inner) return inner;
    }
  }
  return null;
}

// "לקוח: 050-1234567" בתוך הטקסט: יוצא מהפרסום ונשמר רק לנהג
const CUSTOMER_LINE = /^[ \t]*(?:טלפון\s*)?(?:ה)?לקוח(?:ה)?\s*[:\-]?\s*((?:\+?972|0)[\d\s\-]{8,13})\s*$/m;
export function splitCustomerPhone(text) {
  const raw = String(text || "");
  const m = raw.match(CUSTOMER_LINE);
  if (!m) return { text: raw.trim(), customerPhone: "" };
  return { text: raw.replace(m[0], "").replace(/\n{3,}/g, "\n\n").trim(), customerPhone: cleanCustomerPhone(m[1]) };
}

export function cleanCustomerPhone(value) {
  if (value === undefined || value === null || value === "") return "";
  let d = String(value).replace(/\D/g, "");
  if (d.startsWith("972")) d = `0${d.slice(3)}`;
  if (!/^0\d{8,9}$/.test(d)) throw new PublishError(400, "מספר הלקוח לא תקין");
  return d;
}

const sameText = (a, b) => String(a || "").replace(/\s+/g, " ").trim() === String(b || "").replace(/\s+/g, " ").trim();

// באילו קבוצות (מתוך כל הקבוצות של הנהג) נמצא אדם מסוים. לפי המספר, ואם הוא מוסתר לפי המזהה בוואטסאפ (lid).
// allGroups: מה ש-groupFetchAllParticipating מחזיר (אובייקט או מערך). person: { phone, jid, who }
const jidId = (jid) => String(jid || "").split("@")[0].split(":")[0];
export function groupsWithPerson(allGroups, person = {}) {
  const keys = new Set([person.phone, jidId(person.jid), person.who].map((x) => String(x || "")).filter((x) => /^\d{6,}$/.test(x)));
  if (!keys.size) return [];
  return Object.values(allGroups || {})
    .filter((g) => String(g?.id || "").endsWith("@g.us") && !g.isCommunity && Array.isArray(g.participants))
    .filter((g) => g.participants.some((p) => [p?.id, p?.phoneNumber, p?.lid, p?.jid].some((x) => x && keys.has(jidId(x)))))
    .map((g) => ({ id: g.id, name: g.subject || "קבוצה ללא שם" }));
}

// הודעה קצרה שנשמעת כמו "שילמתי": העברתי, שלחתי בביט, בוצע, קישור לתשלום בביט / פייבוקס
const PAY_WORDS = /(?:^|[\s,.!])(?:שילמתי|שולם|העברתי|הועבר|העברה בוצעה|בוצע|בוצעה|שלחתי(?:\s+לך)?(?:\s+ב?(?:ביט|פייבוקס))?|ב?ביט|ב?פייבוקס|bit|paybox)(?=$|[\s,.!🙏👍✅])|bitpay\.co\.il|payboxapp|links\.payboxapp|bit\.ly\/|www\.bit\./i;
export function looksLikePayment(text) {
  const t = String(text || "").trim();
  return Boolean(t) && t.length <= 200 && PAY_WORDS.test(t);
}

export class PublishError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createRidePublisher({
  file,
  getSock = () => null, // (phone) -> sock מחובר של הנהג, או null
  notify = async () => {}, // (phone, event) -> הודעה לנהג בבוט
  onChange = () => {}, // (phone) -> האפליקציה מתעדכנת
  now = Date.now,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  random = Math.random,
  onError = console.error,
  // מחיר הנסיעה מתוך הטקסט, לחישוב עמלה באחוזים (index.js מעביר את extractPrice של matcher.js)
  priceOf = (text) => Number(String(text || "").match(/(?<!\d)(\d{2,4})\s*(?:₪|שח|ש"ח)/)?.[1]) || 0,
  limits: customLimits = {},
  // מה יוצא לקבוצות: (phone, job) -> טקסט. index.js עוטף במראה של ride-alert-text.js (נוסח הנהג)
  formatPost = (phone, job) => job.text,
  // שם קבוצה לפי id (index.js מעביר את groupNameOf), להשלמת רשימה מתווית בוואטסאפ
  groupName = () => "קבוצה",
} = {}) {
  // מה שלא הועבר נלקח מברירת המחדל
  const limits = { ...LIMITS, ...customLimits };
  const state = load();
  const running = new Set(); // job ids שהלולאה שלהם רצה
  const wakers = new Map(); // job id -> מעיר את הלולאה מההפסקה (עצירה מיידית)
  const wake = (job) => wakers.get(job.id)?.();
  const syncTimers = new Map(); // phone|no -> timer

  function load() {
    try {
      if (file && fs.existsSync(file)) {
        const data = JSON.parse(fs.readFileSync(file, "utf8"));
        // אחרי הפעלה מחדש שום דבר לא ממשיך לשלוח לבד
        const jobs = (data.jobs || []).map((j) => (["sending", "queued"].includes(j.state) ? { ...j, state: "paused", stopReason: "restart" } : j));
        return { drivers: data.drivers || {}, jobs, seq: data.seq || 0 };
      }
    } catch (err) {
      onError(err);
    }
    return { drivers: {}, jobs: [], seq: 0 };
  }

  let saveTimer = null;
  function save() {
    if (!file || saveTimer) return;
    saveTimer = setTimeout(flush, 1000);
    saveTimer.unref?.();
  }
  function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!file) return;
    try {
      prune();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(state));
      fs.renameSync(tmp, file);
    } catch (err) {
      onError(err);
    }
  }

  function prune() {
    const cutoff = now() - limits.jobTtlMs * 8; // שומרים יום להיסטוריה
    state.jobs = state.jobs.filter((j) => j.createdAt > cutoff).slice(-300);
  }

  function driver(phone) {
    if (!state.drivers[phone]) state.drivers[phone] = { lists: {}, labels: {}, assoc: {}, pendingAsk: {} };
    const d = state.drivers[phone];
    d.lists ||= {};
    d.labels ||= {};
    d.assoc ||= {};
    d.pendingAsk ||= {};
    return d;
  }

  // מונים לפי יום, לסיכום השבועי (ההפצות עצמן נמחקות אחרי יום). 60 יום אחורה
  const dayOf = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date(ms));
  function bump(phone, key) {
    const d = driver(phone);
    d.stats ||= {};
    const day = dayOf(now());
    d.stats[day] ||= {};
    d.stats[day][key] = (d.stats[day][key] || 0) + 1;
    const old = Object.keys(d.stats).sort().slice(0, -60);
    for (const k of old) delete d.stats[k];
  }
  // ביטול של "ביצע": מורידים מהמונה של היום שבו סומן
  // רק אם נספר ב-setOutcome (r.doneCounted), כדי לא להוריד ממונה שלא עלה
  function undoDone(phone, r) {
    if (!r.doneCounted) return;
    r.doneCounted = false;
    const day = driver(phone).stats?.[dayOf(r.doneAt || now())];
    if (day?.done > 0) day.done--;
  }
  /** סכום המונים בימים (YYYY-MM-DD) */
  function statsFor(phone, days = []) {
    const stats = state.drivers[phone]?.stats || {};
    const out = { published: 0, requesters: 0, given: 0, done: 0 };
    for (const day of days) for (const key of Object.keys(out)) out[key] += Number(stats[day]?.[key]) || 0;
    return out;
  }

  function changed(phone) {
    save();
    try {
      onChange(phone);
    } catch (err) {
      onError(err);
    }
  }

  const emit = (phone, event) => Promise.resolve()
    .then(() => notify(phone, event))
    .catch(onError);

  // ---------- רשימות ----------

  function getLists(phone) {
    const d = driver(phone);
    // name = השם שהנהג בחר (מוצג באפליקציה ובבוט). syncName = שם הרשימה בוואטסאפ לסנכרון
    return LIST_NAMES.map((name, i) => {
      const list = d.lists[i + 1] || { groups: [] };
      const groups = list.groups || [];
      // used = יש בה קבוצות או שם משלך. מוצגות רק הרשימות שבשימוש, ועוד אחת ריקה להוספה
      return { no: i + 1, name: d.titles?.[i + 1] || name, syncName: name, groups, used: Boolean(groups.length || d.titles?.[i + 1]), source: list.source || "", updatedAt: list.updatedAt || 0 };
    });
  }

  // שם משלך לרשימה (למשל "ירושלים"). ריק = חזרה לשם הרגיל
  function setListTitle(phone, no, title) {
    if (!validListNo(no)) throw new PublishError(400, "רשימה לא קיימת");
    const clean = String(title ?? "").replace(/\s+/g, " ").trim();
    if (clean.length > 24) throw new PublishError(400, "שם הרשימה עד 24 תווים");
    const d = driver(phone);
    d.titles = { ...(d.titles || {}) };
    if (clean) d.titles[no] = clean;
    else delete d.titles[no];
    changed(phone);
    return getLists(phone)[no - 1];
  }

  // ---------- מהירות הפצה ----------
  // רגיל = כמו תמיד (עד 50, הפסקה של 8–15 שניות). מהיר / טורבו: פחות הפסקה, יותר סיכון לחסימה
  function speedOf(phone) {
    const s = state.drivers[phone]?.settings?.speed;
    return SPEEDS[s] ? s : "normal";
  }
  function speedLimits(phone) {
    const speed = speedOf(phone);
    if (speed === "normal") return { speed, maxGroups: limits.maxGroups, minGapMs: limits.minGapMs, maxGapMs: limits.maxGapMs };
    return { speed, ...SPEEDS[speed] };
  }
  const maxGroupsFor = (phone) => Math.max(limits.maxGroups, speedLimits(phone).maxGroups);

  function cleanGroups(groups, max = limits.maxGroups) {
    if (!Array.isArray(groups)) throw new PublishError(400, "רשימת קבוצות לא תקינה");
    const seen = new Set();
    const out = [];
    for (const g of groups) {
      const id = String(g?.id || g || "");
      if (!id.endsWith("@g.us") || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, name: String(g?.name || "קבוצה").slice(0, 100) });
    }
    if (out.length > max) {
      throw new PublishError(400, max < 50
        ? `אפשר עד ${max} קבוצות ברשימה. במהירות "מהיר" או "טורבו" אפשר עד 50.`
        : `אפשר עד ${max} קבוצות ברשימה`);
    }
    return out;
  }

  // ---------- היסטוריית שינויים ברשימות (עם החזרה) ----------
  const HISTORY_MAX = 30;
  function remember(phone, nos, text) {
    const d = driver(phone);
    const before = {};
    for (const no of nos) before[no] = (d.lists[no]?.groups || []).map((g) => ({ ...g }));
    d.historySeq = (d.historySeq || 0) + 1;
    d.history = [...(d.history || []), { id: `h${d.historySeq}`, at: now(), text, before }].slice(-HISTORY_MAX);
  }
  function history(phone) {
    return [...(driver(phone).history || [])].reverse().map(({ id, at, text, undone }) => ({ id, at, text, undone: Boolean(undone) }));
  }
  // מחזיר את הרשימות למצב שלפני השינוי
  function undo(phone, id) {
    const d = driver(phone);
    const entry = (d.history || []).find((h) => h.id === String(id));
    if (!entry) throw new PublishError(404, "השינוי לא נמצא");
    if (entry.undone) throw new PublishError(409, "השינוי הזה כבר הוחזר");
    remember(phone, Object.keys(entry.before).map(Number), `הוחזר: ${entry.text}`);
    for (const [no, groups] of Object.entries(entry.before)) d.lists[no] = { groups, source: "app", updatedAt: now() };
    entry.undone = true;
    changed(phone);
    return { lists: getLists(phone), history: history(phone) };
  }

  function setList(phone, no, groups, source = "app", note = "") {
    if (!validListNo(no)) throw new PublishError(400, "רשימה לא קיימת");
    const d = driver(phone);
    const clean = cleanGroups(groups, source === "whatsapp" ? Math.max(maxGroupsFor(phone), 50) : maxGroupsFor(phone));
    remember(phone, [no], note || `הרשימה "${getLists(phone)[no - 1].name}" נשמרה (${clean.length} קבוצות)`);
    d.lists[no] = { groups: clean, source, updatedAt: now() };
    changed(phone);
    return getLists(phone)[no - 1];
  }

  // ---------- סדר הקבוצות ברשימה: העליונה מקבלת ראשונה ----------
  function listGroups(phone, no) {
    if (!validListNo(no)) throw new PublishError(400, "רשימה לא קיימת");
    return [...(driver(phone).lists[no]?.groups || [])];
  }
  function groupIndex(groups, id) {
    const i = groups.findIndex((g) => g.id === String(id));
    if (i < 0) throw new PublishError(404, "הקבוצה לא ברשימה");
    return i;
  }
  const listName = (phone, no) => getLists(phone)[no - 1].name;

  /** to: "first" | "last" | מקום (1 = ראשונה) */
  function moveGroup(phone, no, id, to) {
    const groups = listGroups(phone, no);
    const from = groupIndex(groups, id);
    const [g] = groups.splice(from, 1);
    let pos = to === "first" ? 0 : to === "last" ? groups.length : Number(to) - 1;
    if (!Number.isInteger(pos) || pos < 0) throw new PublishError(400, "מקום לא תקין");
    pos = Math.min(pos, groups.length);
    groups.splice(pos, 0, g);
    return setList(phone, no, groups, "app", `"${g.name}" הוזזה למקום ${pos + 1} ב"${listName(phone, no)}"`);
  }

  function addGroups(phone, no, add) {
    const groups = listGroups(phone, no);
    const fresh = cleanGroups(add, 1000).filter((g) => !groups.some((x) => x.id === g.id));
    if (!fresh.length) throw new PublishError(400, "לא נבחרו קבוצות חדשות");
    return setList(phone, no, [...groups, ...fresh], "app",
      `${fresh.length === 1 ? `"${fresh[0].name}" נוספה` : `נוספו ${fresh.length} קבוצות`} ל"${listName(phone, no)}"`);
  }

  function removeGroup(phone, no, id) {
    const groups = listGroups(phone, no);
    const [g] = groups.splice(groupIndex(groups, id), 1);
    return setList(phone, no, groups, "app", `"${g.name}" הוסרה מ"${listName(phone, no)}"`);
  }

  /** העברה לרשימה אחרת (לסוף שלה) */
  function transferGroup(phone, no, id, toNo) {
    if (!validListNo(toNo) || Number(toNo) === Number(no)) throw new PublishError(400, "בחר רשימה אחרת");
    const from = listGroups(phone, no);
    const [g] = from.splice(groupIndex(from, id), 1);
    const target = listGroups(phone, toNo).filter((x) => x.id !== g.id);
    const max = maxGroupsFor(phone);
    if (target.length >= max) throw new PublishError(400, `ב"${listName(phone, toNo)}" כבר ${max} קבוצות`);
    const d = driver(phone);
    remember(phone, [Number(no), Number(toNo)], `"${g.name}" הועברה מ"${listName(phone, no)}" ל"${listName(phone, toNo)}"`);
    d.lists[no] = { groups: from, source: "app", updatedAt: now() };
    d.lists[toNo] = { groups: [...target, g], source: "app", updatedAt: now() };
    changed(phone);
    return getLists(phone);
  }

  /** באילו רשימות הקבוצה נמצאת (לתווית "כבר ב: ...") */
  function listsOfGroup(phone, id) {
    return getLists(phone).filter((l) => l.groups.some((g) => g.id === id)).map((l) => ({ no: l.no, name: l.name }));
  }

  // הוספה / הסרה לפי מספרים ברשימת כל הקבוצות (לבוט)
  function editList(phone, no, allGroups, { add = [], remove = [] }) {
    const current = getLists(phone)[no - 1].groups;
    const byIndex = (n) => allGroups[n - 1];
    const removeIds = new Set(remove.map(byIndex).filter(Boolean).map((g) => g.id));
    const next = current.filter((g) => !removeIds.has(g.id));
    for (const g of add.map(byIndex).filter(Boolean)) if (!next.some((x) => x.id === g.id)) next.push(g);
    return setList(phone, no, next, "bot");
  }

  // ---------- הפצה ----------
  // מצב הפצה: queued (מחכה שהפצה אחרת תסיים) | sending | stopped | paused | done
  // מצב מבקש: "" | given (קיבל ממך) | done (ביצע) | cancelled (לא לקח / בסוף לא)
  // ובנוסף dismissed: הנהג הסיר את הבקשה (לא רוצה לתת לו). לא מקבל "נ", ואפשר להחזיר

  const isLive = (job) => !job.deleted && !job.closedAt && now() - job.createdAt < limits.jobTtlMs;

  const publicJob = (job) => ({
    id: job.id,
    text: job.text,
    list: job.list,
    listName: driver(job.phone).titles?.[job.list] || LIST_NAMES[job.list - 1] || "",
    state: job.state,
    stopReason: job.stopReason || "",
    createdAt: job.createdAt,
    editedAt: job.editedAt || 0,
    customerPhone: job.customerPhone || "",
    groups: job.groups.map(({ id, name, status, at }) => ({ id, name, status, at: at || 0 })),
    sent: job.groups.filter((g) => g.status === "sent").length,
    pending: job.groups.filter((g) => g.status === "pending").length,
    removed: job.groups.filter((g) => g.status === "removed").length,
    requesters: job.requesters.map((r, i) => ({
      n: i + 1, name: r.name, phone: r.phone, group: r.groupName, text: r.text, at: r.at,
      private: Boolean(r.private), quoted: r.quoted !== false,
      status: r.status || "", dismissed: Boolean(r.dismissed), thanked: Boolean(r.thankedAt), takenSent: Boolean(r.takenAt), signal: r.signal || "", signalAt: r.signalAt || 0, paidFee: r.fee || 0, feePaid: Boolean(feeEntry(job.phone, job.id, i + 1)?.paidAt), canChat: Boolean(r.phone || r.jid),
    })),
    givenTo: job.givenTo || 0,
    price: job.price || 0,
    fee: feeOf(job.phone, job),
    manualFee: hasManualFee(job) ? job.manualFee : null,
    closed: Boolean(job.closedAt),
    closedAt: job.closedAt || 0,
    doneBy: job.requesters.findIndex((r) => r.status === "done") + 1,
    // כמה מבקשים עוד לא קיבלו "נ" (רק אחרי שהנסיעה ניתנה למישהו)
    takenPending: job.requesters.some((r) => ["given", "done"].includes(r.status)) ? takenTargets(job).length : 0,
  });

  function jobsOf(phone) {
    return state.jobs.filter((j) => j.phone === phone && !j.deleted).slice(-15).reverse().map(publicJob);
  }

  function findJob(phone, id) {
    const job = state.jobs.find((j) => j.id === String(id) && j.phone === phone && !j.deleted);
    if (!job) throw new PublishError(404, "ההפצה לא נמצאה");
    return job;
  }

  function findRequester(job, n) {
    const r = job.requesters[Number(n) - 1];
    if (!r) throw new PublishError(404, "המבקש לא נמצא");
    return r;
  }

  function newId() {
    state.seq = (state.seq || 0) + 1;
    // ספרות בלבד: מזהה שאפשר להקליד בבוט (normalizeText מוחק אותיות לטיניות)
    return `${(now() % 100000).toString().padStart(5, "0")}${state.seq % 1000}`;
  }

  const sendingJob = (phone) => state.jobs.find((j) => j.phone === phone && j.state === "sending" && !j.deleted);

  function checkHourLimit(phone) {
    const hourAgo = now() - 60 * 60 * 1000;
    if (state.jobs.filter((j) => j.phone === phone && j.createdAt > hourAgo).length >= limits.publishesPerHour) {
      throw new PublishError(429, `אפשר עד ${limits.publishesPerHour} הפצות בשעה, כדי שוואטסאפ לא יחסום את המספר שלך`);
    }
  }

  function cleanText(text) {
    const body = String(text || "").trim();
    if (body.length < 3) throw new PublishError(400, "כתוב את פרטי הנסיעה");
    if (body.length > limits.maxText) throw new PublishError(400, `עד ${limits.maxText} תווים`);
    return body;
  }

  // הפצה חדשה. כשהפצה אחרת בשליחה, החדשה נכנסת לתור ויוצאת מיד אחריה
  function start(phone, { text, list = 1, customerPhone } = {}) {
    const split = splitCustomerPhone(text);
    const body = cleanText(split.text);
    const phoneOfCustomer = cleanCustomerPhone(customerPhone) || split.customerPhone;
    const no = Number(list);
    const groups = getLists(phone)[no - 1]?.groups;
    if (!groups) throw new PublishError(400, "רשימה לא קיימת");
    if (!groups.length) throw new PublishError(400, `רשימת "${getLists(phone)[no - 1].name}" ריקה. הוסף אליה קבוצות.`);
    if (!getSock(phone)) throw new PublishError(409, "הוואטסאפ שלך לא מחובר כרגע");
    checkHourLimit(phone);
    const job = {
      id: newId(),
      phone,
      text: body,
      list: no,
      customerPhone: phoneOfCustomer,
      price: priceOf(body) || 0,
      state: sendingJob(phone) ? "queued" : "sending",
      createdAt: now(),
      groups: groups.map((g) => ({ id: g.id, name: g.name, status: "pending" })),
      requesters: [],
      givenTo: 0,
    };
    state.jobs.push(job);
    bump(phone, "published");
    changed(phone);
    if (job.state === "sending") run(job);
    return publicJob(job);
  }

  // שוב, מאותה הפצה: הודעה חדשה לכל הקבוצות ברשימה
  function republish(phone, id) {
    const old = findJob(phone, id);
    return start(phone, { text: old.text, list: old.list, customerPhone: old.customerPhone || undefined });
  }

  function resume(phone, id) {
    const job = findJob(phone, id);
    if (job.state === "sending" || job.state === "queued") return publicJob(job);
    if (!job.groups.some((g) => g.status === "pending")) throw new PublishError(409, "הנסיעה כבר נשלחה לכל הקבוצות");
    if (now() - job.createdAt > limits.jobTtlMs) throw new PublishError(410, "ההפצה ישנה מדי. לחץ \"הפץ שוב\".");
    if (!getSock(phone)) throw new PublishError(409, "הוואטסאפ שלך לא מחובר כרגע");
    job.state = sendingJob(phone) ? "queued" : "sending";
    job.stopReason = "";
    changed(phone);
    if (job.state === "sending") run(job);
    return publicJob(job);
  }

  function stop(phone, id) {
    const job = findJob(phone, id);
    if (job.state === "sending" || job.state === "queued") {
      const wasQueued = job.state === "queued";
      job.state = "stopped";
      job.stopReason = "manual";
      changed(phone);
      wake(job);
      if (wasQueued) emit(phone, { type: "finished", job: publicJob(job) });
    }
    return publicJob(job);
  }

  // ההפצה הבאה בתור של אותו נהג
  function next(phone) {
    if (sendingJob(phone)) return;
    const queued = state.jobs.find((j) => j.phone === phone && j.state === "queued" && !j.deleted);
    if (!queued) return;
    queued.state = "sending";
    changed(phone);
    run(queued);
  }

  async function run(job) {
    if (running.has(job.id)) return;
    running.add(job.id);
    let sentNow = 0;
    try {
      for (const group of job.groups) {
        if (job.state !== "sending") break;
        if (group.status !== "pending") continue;
        if (sentNow > 0) {
          // ההפסקה לפי המהירות שהנהג בחר (רגיל = כמו תמיד)
          const sp = speedLimits(job.phone);
          const gap = sp.minGapMs + Math.floor(random() * (sp.maxGapMs - sp.minGapMs + 1));
          await Promise.race([sleep(gap), new Promise((r) => wakers.set(job.id, r))]);
          wakers.delete(job.id);
          if (job.state !== "sending") break;
        }
        const sock = getSock(job.phone);
        if (!sock) {
          job.state = "paused";
          job.stopReason = "disconnected";
          break;
        }
        try {
          let body = job.text;
          try {
            body = formatPost(job.phone, job) || job.text;
          } catch (err) {
            onError(err);
          }
          // מה שנשלח בפועל, כדי לזהות אותו כשהוא חוזר מהקבוצה
          if (body !== job.text && !(job.sentTexts || []).includes(body)) job.sentTexts = [...(job.sentTexts || []), body].slice(-5);
          const sent = await sock.sendMessage(group.id, { text: body });
          group.status = "sent";
          group.msgId = sent?.key?.id || "";
          group.at = now();
          sentNow++;
        } catch (err) {
          group.status = "failed";
          group.error = String(err?.message || err).slice(0, 100);
        }
        changed(job.phone);
      }
      if (job.state === "sending") job.state = "done";
    } catch (err) {
      onError(err);
      if (job.state === "sending") {
        job.state = "paused";
        job.stopReason = "error";
      }
    } finally {
      running.delete(job.id);
      wakers.delete(job.id);
      changed(job.phone);
      await emit(job.phone, { type: "finished", job: publicJob(job) });
      next(job.phone);
    }
  }

  // עריכה: מעכשיו והלאה. הודעות שכבר נשלחו לקבוצות לא משתנות. רק הקבוצות שעוד לא קיבלו יקבלו את הנוסח החדש
  function edit(phone, id, { text, customerPhone, price } = {}) {
    const job = findJob(phone, id);
    if (customerPhone !== undefined) job.customerPhone = cleanCustomerPhone(customerPhone);
    if (price !== undefined) job.price = cleanPrice(price);
    if (text !== undefined) {
      const split = splitCustomerPhone(text);
      const body = cleanText(split.text);
      if (split.customerPhone) job.customerPhone = split.customerPhone;
      if (body !== job.text) {
        // הנוסח הקודם כבר בקבוצות: עדיין לא לסרוק אותו כנסיעה אצל הנהג
        job.oldTexts = [...(job.oldTexts || []), job.text].slice(-5);
        job.text = body;
        if (price === undefined) job.price = priceOf(body) || job.price || 0;
      }
      job.editedAt = now();
    }
    changed(phone);
    return { job: publicJob(job), pending: job.groups.filter((g) => g.status === "pending").length };
  }

  // סגירה בלי תשלום ובלי הודעת תודה: הנסיעה גמורה. עוצר שליחה, ומבקשים חדשים כבר לא נקלטים.
  // לא שולח שום הודעה לאף אחד
  function close(phone, id) {
    const job = findJob(phone, id);
    if (job.state === "sending" || job.state === "queued") {
      const wasQueued = job.state === "queued";
      job.state = "stopped";
      job.stopReason = "closed";
      wake(job);
      if (wasQueued) emit(phone, { type: "finished", job: publicJob(job) });
    }
    if (!job.closedAt) {
      job.closedAt = now();
      const given = job.requesters.find((r) => r.status === "given");
      if (given && !job.requesters.some((r) => r.status === "done")) {
        given.status = "done";
        given.doneAt = now();
        bump(phone, "done");
      }
    }
    changed(phone);
    return publicJob(job);
  }

  // מחיקה מהרשימה שלך (באפליקציה ובבוט). לא נוגע בהודעות שבקבוצות
  function archive(phone, id) {
    const job = findJob(phone, id);
    if (job.state === "sending" || job.state === "queued") {
      job.state = "stopped";
      job.stopReason = "manual";
      wake(job);
    }
    job.deleted = true;
    changed(phone);
    return { id: job.id };
  }

  // הודעה שהנהג עצמו שלח בהפצה: לא לסרוק אותה כנסיעה אצלו
  function isOwnPublished(phone, text) {
    const cutoff = now() - limits.jobTtlMs;
    return state.jobs.some((j) => j.phone === phone && j.createdAt > cutoff && [j.text, ...(j.oldTexts || []), ...(j.sentTexts || [])].some((t) => sameText(t, text)));
  }

  const jobForQuote = (phone, quoted, groupJid) => state.jobs.find((j) => j.phone === phone && isLive(j) &&
    j.groups.some((g) => g.msgId === quoted && (!groupJid || g.id === groupJid)));

  // תשובה בלי ציטוט בקבוצה ("ת 4", "ת5", "ת פה") נחשבת רק כשהיא ממש מיד אחרי ההפצה:
  // עד דקה מההודעה שלך באותה קבוצה, ובלי אף הודעה של מישהו אחר באמצע. לא עוצרת, ומסומנת "בלי ציטוט"
  const groupLastOther = new Map(); // phone|groupJid -> מתי כתב בקבוצה מישהו אחר
  function noteGroupText(phone, groupJid, text, fromMe) {
    if (fromMe) return;
    groupLastOther.set(`${phone}|${groupJid}`, now());
  }

  function jobForUnquoted(phone, groupJid, text) {
    const clean = String(text || "").trim();
    if (!clean || clean.length > 30 || !CLAIM_RE.test(clean)) return null;
    const otherAt = groupLastOther.get(`${phone}|${groupJid}`) || 0;
    return state.jobs.filter((j) => j.phone === phone && isLive(j) && !j.requesters.some((r) => r.status === "done") &&
      j.groups.some((g) => g.id === groupJid && g.status === "sent" && now() - (g.at || 0) <= limits.unquotedWindowMs && otherAt < g.at)).at(-1) || null;
  }

  // בדיקה מהירה, לפני שמחפשים את מספר הטלפון של הכותב
  function repliesToMine(phone, message, groupJid, text = "") {
    const quoted = quotedIdOf(message);
    if (quoted) return Boolean(jobForQuote(phone, quoted, groupJid));
    return Boolean(jobForUnquoted(phone, groupJid, text));
  }

  // אותו אדם, גם כשכתב פעם בקבוצה ופעם בפרטי: לפי המספר, ואם הוא מוסתר לפי המזהה בוואטסאפ
  const idPart = (jid) => String(jid || "").split("@")[0].split(":")[0];
  function samePerson(r, requester) {
    if (r.phone && requester.phone) return r.phone === requester.phone;
    const ids = new Set([r.who, idPart(r.jid), r.phone].filter(Boolean));
    return [requester.who, idPart(requester.jid), requester.phone].filter(Boolean).some((x) => ids.has(x));
  }

  function addRequester(phone, job, requester, { stops }) {
    const known = job.requesters.find((r) => samePerson(r, requester));
    if (known) {
      // כבר מבקש (בקבוצה או בפרטי): בלי התראה נוספת. רק משלימים פרטים, וציטוט עכשיו עוצר
      let touched = false;
      if (!known.phone && requester.phone) { known.phone = requester.phone; touched = true; }
      if (!known.groupName && requester.groupName) { known.groupName = requester.groupName; touched = true; }
      if (stops && known.quoted === false) {
        known.quoted = true;
        touched = true;
        if (job.state === "sending") {
          job.state = "stopped";
          job.stopReason = "request";
          wake(job);
        }
      }
      if (touched) changed(phone);
      return true;
    }
    if (job.requesters.length >= limits.maxRequesters) return true;
    job.requesters.push(requester);
    bump(phone, "requesters");
    if (stops && job.state === "sending") {
      job.state = "stopped";
      job.stopReason = "request";
      wake(job);
    }
    changed(phone);
    const pub = publicJob(job);
    emit(phone, {
      type: "request",
      job: pub,
      requester: { ...pub.requesters.at(-1), quote: { groupJid: requester.groupJid, msgId: requester.msgId, participant: requester.jid, text: requester.text } },
    });
    return true;
  }

  // הודעה בקבוצה מהוואטסאפ של הנהג. מחזיר true כשזו תשובה על הפצה שלו
  function onGroupMessage(phone, { message, msgKey, groupJid, groupName = "", senderPhone = "", senderName = "", text = "" }) {
    if (!message || msgKey?.fromMe) return false;
    const quoted = quotedIdOf(message);
    const job = quoted ? jobForQuote(phone, quoted, groupJid) : jobForUnquoted(phone, groupJid, text);
    if (!job) return false;
    const realPhone = /^\d{9,13}$/.test(String(senderPhone)) ? String(senderPhone) : "";
    // "מ" / "ס" בציטוט של ההפצה, ממי שכבר קיבל ממך את הנסיעה
    const signal = signalOf(text);
    if (signal) {
      const r = givenRequester(job, { who: realPhone || idPart(msgKey?.participant), jid: msgKey?.participant || "", phone: realPhone });
      if (r) return applySignal(phone, job, r, signal);
    }
    return addRequester(phone, job, {
      who: realPhone || idPart(msgKey?.participant),
      jid: msgKey?.participant || "",
      name: String(senderName || "").slice(0, 60) || "נהג",
      phone: realPhone,
      groupJid,
      groupName: String(groupName || job.groups.find((g) => g.id === groupJid)?.name || "").slice(0, 100),
      text: String(text || "").slice(0, 300),
      at: now(),
      msgId: msgKey?.id || "",
      quoted: Boolean(quoted),
    }, { stops: Boolean(quoted) });
  }

  // הודעה פרטית לנהג על נסיעה שהפיץ.
  // "השב בפרטי" (עם ציטוט של ההודעה בקבוצה) נחשב כמו ציטוט בקבוצה ועוצר.
  // הודעה פרטית קצרה בלי ציטוט ("ת 4") נחשבת רק עד דקה מהשליחה האחרונה של ההפצה, ולא עוצרת
  const CLAIM_RE = /^(?:ת|תן|תני|אני|שלי|לי|לוקח|אקח|לקחתי|מאשר|יכול|פנוי|רוצה|אשמח|בדרך|כמה|מתי|איפה|הנסיעה|נסיעה)(?=[\s,.!?0-9'"׳״]|$)/;
  function onPrivateMessage(phone, { message, msgKey, chatJid, senderPhone = "", senderName = "", text = "" }) {
    if (!message || msgKey?.fromMe) return false;
    const realPhone = /^\d{9,13}$/.test(String(senderPhone)) ? String(senderPhone) : "";
    const who = realPhone || idPart(chatJid);
    if (!who) return false;
    const quoted = quotedIdOf(message);
    // "מ" / "ס" בפרטי ממי שקיבל ממך נסיעה: מעדכן את הסימון שלו (עם ציטוט או בלי)
    const signal = signalOf(text);
    if (signal) {
      const person = { who, jid: chatJid || "", phone: realPhone };
      const quotedJob = quoted ? jobForQuote(phone, quoted, null) : null;
      const jobs = quotedJob ? [quotedJob] : state.jobs.filter((j) => j.phone === phone && isLive(j)).reverse();
      for (const j of jobs) {
        const r = givenRequester(j, person);
        if (r) return applySignal(phone, j, r, signal);
      }
    }
    let job = quoted ? jobForQuote(phone, quoted, null) : null;
    const quotedReply = Boolean(job);
    if (!job) {
      const clean = String(text || "").trim();
      if (!clean || clean.length > 30 || !CLAIM_RE.test(clean)) return false;
      job = state.jobs.filter((j) => j.phone === phone && isLive(j) && !j.requesters.some((r) => r.status === "done") &&
        j.groups.some((g) => g.status === "sent" && now() - (g.at || 0) <= limits.unquotedWindowMs)).at(-1);
      if (!job) return false;
    }
    const group = quotedReply ? job.groups.find((g) => g.msgId === quoted) : null;
    return addRequester(phone, job, {
      who,
      jid: chatJid || "",
      name: String(senderName || "").slice(0, 60) || "נהג",
      phone: realPhone,
      groupJid: "",
      groupName: group?.name || "",
      text: String(text || "").slice(0, 300),
      at: now(),
      msgId: "",
      private: true,
      quoted: quotedReply,
    }, { stops: quotedReply });
  }

  // "מ" = מתקשר עכשיו ללקוח. "ס" = סגר עם הלקוח ולוקח את הנסיעה.
  // רק מסמן ומודיע לך. "ביצע" נשאר באישור שלך
  const SIGNALS = [["calling", /^(?:מ|מתקשר|מתקשרת|מתקשר אליו|מתקשר ללקוח)$/], ["agreed", /^(?:ס|סגור|סגרתי|סגרנו|סגרתי איתו|סגרתי עם הלקוח)$/]];
  function signalOf(text) {
    const clean = String(text || "").replace(/[\u200e\u200f\u202a-\u202e]/g, "").trim().replace(/[\s.,!'"׳״👍✅]+$/u, "").trim();
    if (!clean || clean.length > 20) return "";
    return SIGNALS.find(([, re]) => re.test(clean))?.[0] || "";
  }

  // המבקש שקיבל ממך את הנסיעה הזו (ועוד לא סומן "ביצע")
  function givenRequester(job, person) {
    return job.requesters.find((r) => r.status === "given" && !r.dismissed && samePerson(r, person)) || null;
  }

  function applySignal(phone, job, r, signal) {
    // "מ" אחרי "ס" לא מוריד את הסימון; אותו סימון פעמיים: בלי התראה נוספת
    if (r.signal === signal || (r.signal === "agreed" && signal === "calling")) return true;
    r.signal = signal;
    r.signalAt = now();
    changed(phone);
    const pub = publicJob(job);
    const n = job.requesters.indexOf(r) + 1;
    emit(phone, { type: "signal", signal, job: pub, requester: pub.requesters[n - 1] });
    return true;
  }

  function targetOf(r) {
    const target = r.phone ? `${r.phone}@s.whatsapp.net` : r.jid;
    if (!target) throw new PublishError(409, "אין מספר של המבקש. פנה אליו בקבוצה.");
    return target;
  }

  // "תן לו": פרטי הנסיעה (ומספר הלקוח) בפרטי למבקש, מהוואטסאפ של הנהג.
  // אפשר לתת שוב למישהו אחר: מי שקיבל קודם ולא ביצע מסומן "לא לקח"
  async function give(phone, id, n) {
    const job = findJob(phone, id);
    const r = findRequester(job, n);
    if (job.requesters.some((x) => x.status === "done")) throw new PublishError(409, "הנסיעה כבר סומנה כבוצעה");
    const sock = getSock(phone);
    if (!sock) throw new PublishError(409, "הוואטסאפ שלך לא מחובר כרגע");
    let text = `✅ *הנסיעה שלך:*\n\n${job.text}\n\n🆔 נסיעה מספר ${job.id}`;
    if (job.customerPhone) text += `\n\n📞 טלפון הלקוח: ${job.customerPhone}`;
    text += `\n\nבהצלחה! 🚕`;
    await sock.sendMessage(targetOf(r), { text });
    for (const other of job.requesters) if (other !== r && other.status === "given") other.status = "cancelled";
    if (r.status !== "given") bump(phone, "given");
    if (r.status !== "given") {
      r.signal = "";
      r.signalAt = 0;
    }
    r.status = "given";
    r.dismissed = false;
    r.givenAt = now();
    job.givenTo = Number(n);
    if (job.state === "sending" || job.state === "queued") {
      job.state = "stopped";
      job.stopReason = "given";
      wake(job);
    }
    changed(phone);
    return publicJob(job);
  }

  // ביצע: הנסיעה נגמרה. לא לקח: חוזרים לחלק אותה (לתת לאחר או להמשיך להפיץ)
  function setOutcome(phone, id, n, outcome) {
    const job = findJob(phone, id);
    const r = findRequester(job, n);
    if (!["done", "cancelled"].includes(outcome)) throw new PublishError(400, "מצב לא תקין");
    if (outcome === "done" && r.status !== "done") {
      bump(phone, "done");
      r.doneCounted = true;
    }
    if (outcome === "cancelled" && r.status === "done") undoDone(phone, r);
    if (outcome === "done") r.dismissed = false;
    cancelFee(phone, job, Number(n), outcome === "cancelled");
    r.status = outcome;
    if (outcome === "done") {
      r.doneAt = now();
      job.givenTo = Number(n);
      for (const other of job.requesters) if (other !== r && other.status === "given") other.status = "cancelled";
    } else if (job.givenTo === Number(n)) {
      job.givenTo = 0;
    }
    changed(phone);
    return publicJob(job);
  }

  // הסרת בקשה: "לא רוצה לתת לו". אם כבר קיבל או ביצע, מסומן "בסוף לא" והנסיעה פנויה שוב.
  // לא נשלחת לו שום הודעה, והוא לא מקבל "נ" לשאר. on=false מחזיר אותו לרשימה
  function dismiss(phone, id, n, on = true) {
    const job = findJob(phone, id);
    const r = findRequester(job, n);
    if (on && ["given", "done"].includes(r.status)) {
      if (r.status === "done") {
        undoDone(phone, r);
        cancelFee(phone, job, Number(n), true);
      }
      r.status = "cancelled";
      if (job.givenTo === Number(n)) job.givenTo = 0;
    }
    r.dismissed = Boolean(on);
    changed(phone);
    return publicJob(job);
  }

  // ---------- תשלום ועמלה ----------
  // לכל נהג: עמלה קבועה (₪) או אחוז ממחיר הנסיעה, ואמצעי תשלום (ביט, פייבוקס, העברה בנקאית, אחר)

  const PAY_METHODS = [["bit", "ביט"], ["paybox", "פייבוקס"], ["bank", "העברה בנקאית"], ["other", "אחר"]];
  const money = (n) => `${Math.round(n * 100) / 100} ₪`;

  function getSettings(phone) {
    const s = driver(phone).settings || {};
    const pay = { bit: "", paybox: "", bank: "", other: "", ...(s.pay || {}) };
    if (s.payInfo && !pay.other) pay.other = s.payInfo; // הגדרה ישנה בשורה אחת
    return {
      feeMode: s.feeMode === "percent" ? "percent" : "fixed",
      fee: Number(s.fee) || 0,
      percent: Number(s.percent) || 0,
      pay,
      thanks: s.thanks || "",
      template: s.template || "",
      speed: SPEEDS[s.speed] ? s.speed : "normal",
      // תזכורת עמלה אוטומטית: אחרי כמה ימים בלי תשלום (פעם אחת לכל נסיעה). 0 = כבוי
      remindDays: Number(s.remindDays) || 0,
    };
  }

  function setSettings(phone, { feeMode, fee, percent, pay, payInfo, thanks, template, speed, remindDays } = {}) {
    const d = driver(phone);
    const current = getSettings(phone);
    if (feeMode !== undefined) {
      if (!["fixed", "percent"].includes(feeMode)) throw new PublishError(400, "סוג עמלה לא תקין");
      current.feeMode = feeMode;
    }
    if (fee !== undefined) {
      const n = Number(fee);
      if (!(n >= 0 && n <= 500)) throw new PublishError(400, "העמלה צריכה להיות בין 0 ל-500 ₪");
      current.fee = Math.round(n * 100) / 100;
    }
    if (percent !== undefined) {
      const n = Number(percent);
      if (!(n >= 0 && n <= 50)) throw new PublishError(400, "האחוז צריך להיות בין 0 ל-50");
      current.percent = Math.round(n * 10) / 10;
    }
    if (pay && typeof pay === "object") {
      for (const [key] of PAY_METHODS) if (pay[key] !== undefined) current.pay[key] = String(pay[key] ?? "").trim().slice(0, 120);
    }
    if (payInfo !== undefined) current.pay.other = String(payInfo).trim().slice(0, 120);
    if (thanks !== undefined) current.thanks = String(thanks).trim().slice(0, 200);
    // ריק = ההודעה המוכנה
    if (template !== undefined) {
      const text = String(template ?? "").replace(/\r\n/g, "\n").trim();
      if (text.length > 1500) throw new PublishError(400, "ההודעה ארוכה מדי (עד 1500 תווים)");
      current.template = text;
    }
    if (speed !== undefined) {
      if (!SPEEDS[speed]) throw new PublishError(400, "מהירות לא תקינה");
      current.speed = speed;
    }
    if (remindDays !== undefined) {
      const n = Number(remindDays);
      if (!Number.isInteger(n) || n < 0 || n > 14) throw new PublishError(400, "תזכורת אוטומטית: בין 1 ל-14 ימים, או 0 לכבות");
      current.remindDays = n;
    }
    d.settings = { ...current };
    delete d.settings.payInfo;
    // מהירות עם יותר קבוצות: רשימות שמסונכרנות מוואטסאפ מקבלות את הקבוצות שנחתכו ב-25
    if (speed !== undefined) refillFromLabels(phone);
    changed(phone);
    return current;
  }

  function cleanPrice(value) {
    if (value === undefined || value === null || value === "") return 0;
    const n = Number(String(value).replace(/[^\d.]/g, ""));
    if (!(n >= 0 && n <= 5000)) throw new PublishError(400, "מחיר לא תקין");
    return Math.round(n * 100) / 100;
  }

  function setPrice(phone, id, price) {
    const job = findJob(phone, id);
    job.price = cleanPrice(price);
    changed(phone);
    return publicJob(job);
  }

  // כמה עמלה על הנסיעה הזו. null = באחוזים ואין מחיר. סכום שהנהג הקליד לנסיעה גובר על ההגדרה
  const hasManualFee = (job) => job.manualFee !== undefined && job.manualFee !== null;
  function feeOf(phone, job) {
    if (hasManualFee(job)) return job.manualFee;
    const s = getSettings(phone);
    if (s.feeMode === "percent") {
      if (!s.percent) return 0;
      if (!job.price) return null;
      return Math.round(job.price * s.percent) / 100;
    }
    return s.fee;
  }

  // נוסח משלך: כל ההודעה כמו שכתבת, והשדות בסוגריים מסולסלים מתמלאים לבד.
  // שורה עם שדה ריק (למשל {ביט} כשלא מילאת ביט) לא נשלחת
  const FIELDS = ["שם", "נסיעה", "מספר", "מחיר", "עמלה", "אחוז", "ביט", "פייבוקס", "העברה", "אחר"];
  // כל הנסיעה, כל שורה כמו שנכתבה (בלי שורות ריקות)
  const rideText = (job) => String(job.text || "").split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
  function fieldValues(phone, job, r) {
    const s = getSettings(phone);
    const fee = feeOf(phone, job);
    return {
      "שם": r?.name && r.name !== "נהג" ? r.name : "",
      "נסיעה": rideText(job),
      "מספר": job.id ? String(job.id) : "",
      "מחיר": job.price ? money(job.price) : "",
      "עמלה": fee ? money(fee) : "",
      "אחוז": s.feeMode === "percent" && s.percent && !hasManualFee(job) ? `${s.percent}%` : "",
      "ביט": s.pay.bit,
      "פייבוקס": s.pay.paybox,
      "העברה": s.pay.bank,
      "אחר": s.pay.other,
    };
  }

  function fillTemplate(template, values) {
    const field = /\{([^{}]{1,12})\}/g;
    return template.split("\n")
      .filter((line) => ![...line.matchAll(field)].some((m) => Object.hasOwn(values, m[1].trim()) && !values[m[1].trim()]))
      .map((line) => line.replace(field, (all, key) => (Object.hasOwn(values, key.trim()) ? values[key.trim()] : all)))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  // ההודעה המוכנה כנוסח עם שדות, נקודת התחלה לעריכה
  function defaultTemplate(phone) {
    const s = getSettings(phone);
    const lines = ["🙏 *תודה {שם} על הנסיעה!*", "🚕 {נסיעה}", "🆔 נסיעה מספר {מספר}", ""];
    if (s.feeMode === "percent") lines.push("💵 מחיר הנסיעה: {מחיר}", "💰 *עמלה {אחוז}: {עמלה}*");
    else lines.push("💰 *עמלה: {עמלה}*");
    lines.push("", "💳 *לתשלום:*", "• ביט: {ביט}", "• פייבוקס: {פייבוקס}", "• העברה בנקאית: {העברה}", "• {אחר}", "", "אשמח שתעביר כשנוח לך 🙂", "📸 אחרי ההעברה, שלח לי צילום מסך");
    if (s.thanks) lines.push("", s.thanks);
    lines.push("", "נסיעה טובה ובהצלחה! 🍀");
    return lines.join("\n");
  }

  // נוסח משלך בלי {מספר}: מספר הנסיעה נכנס מתחת לשורה של הנסיעה (או בסוף)
  function withRideNo(template) {
    if (template.includes("{מספר}")) return template;
    const lines = template.split("\n");
    const at = lines.findIndex((l) => l.includes("{נסיעה}"));
    if (at < 0) return `${template}\n🆔 נסיעה מספר {מספר}`;
    lines.splice(at + 1, 0, "🆔 נסיעה מספר {מספר}");
    return lines.join("\n");
  }

  function thanksText(phone, job, r) {
    const s = getSettings(phone);
    if (s.template) return fillTemplate(withRideNo(s.template), fieldValues(phone, job, r));
    const route = rideText(job);
    const name = r?.name && r.name !== "נהג" ? ` ${r.name}` : "";
    let text = `🙏 *תודה${name} על הנסיעה!*`;
    if (route) text += `\n🚕 ${route}`;
    if (job.id) text += `\n🆔 נסיעה מספר ${job.id}`;
    const fee = feeOf(phone, job);
    if (fee) {
      if (s.feeMode === "percent" && !hasManualFee(job)) {
        text += `\n\n💵 מחיר הנסיעה: ${money(job.price)}`;
        text += `\n💰 *עמלה ${s.percent}%: ${money(fee)}*`;
      } else {
        text += `\n\n💰 *עמלה: ${money(fee)}*`;
      }
      const ways = PAY_METHODS.filter(([key]) => s.pay[key]).map(([key, label]) => `• ${label}: ${s.pay[key]}`);
      if (ways.length) text += `\n\n💳 *לתשלום:*\n${ways.join("\n")}`;
      text += `\n\nאשמח שתעביר כשנוח לך 🙂\n📸 אחרי ההעברה, שלח לי צילום מסך`;
    }
    if (s.thanks) text += `\n\n${s.thanks}`;
    text += `\n\nנסיעה טובה ובהצלחה! 🍀`;
    return text;
  }

  // סכום עמלה שהנהג מקליד לנסיעה הזו (במקום הקבוע או האחוז). ריק = לפי ההגדרה
  function cleanFee(value) {
    const digits = String(value).replace(/[^\d.]/g, "");
    const n = Number(digits);
    if (!digits || !(n >= 0 && n <= 1000)) throw new PublishError(400, "העמלה צריכה להיות בין 0 ל-1000 ₪");
    return Math.round(n * 100) / 100;
  }

  async function sendThanks(phone, id, n, { price, fee } = {}) {
    const job = findJob(phone, id);
    const r = findRequester(job, n);
    if (price !== undefined && price !== null && price !== "") job.price = cleanPrice(price);
    if (fee !== undefined && fee !== null && fee !== "") job.manualFee = cleanFee(fee);
    if (feeOf(phone, job) === null) {
      throw new PublishError(400, `כדי לחשב ${getSettings(phone).percent}% צריך את מחיר הנסיעה. כתוב אותו.`);
    }
    const sock = getSock(phone);
    if (!sock) throw new PublishError(409, "הוואטסאפ שלך לא מחובר כרגע");
    await sock.sendMessage(targetOf(r), { text: thanksText(phone, job, r) });
    r.thankedAt = now();
    r.fee = feeOf(phone, job) || 0;
    if (r.status !== "done") {
      r.status = "done";
      r.doneAt = now();
      job.givenTo = Number(n);
    }
    recordFee(phone, job, r, Number(n));
    changed(phone);
    return publicJob(job);
  }

  // ---------- מעקב עמלות ----------
  // כל הודעת תודה עם עמלה נרשמת כאן, ונשארת גם אחרי שההפצה עצמה נמחקת (אחרי יום).
  // הנהג מסמן מי שילם, שולח תזכורת עדינה למי שלא, ורואה סיכום לכל חודש.
  const FEE_KEEP_MS = 400 * 24 * 60 * 60 * 1000;
  const FEE_MAX = 1000;
  const REMIND_GAP_MS = 12 * 60 * 60 * 1000; // תזכורת לאותו אדם: לא יותר מפעם ב-12 שעות
  const feeKey = (jobId, n) => `${jobId}:${n}`;
  function feeList(phone) {
    const d = driver(phone);
    d.fees ||= [];
    return d.fees;
  }
  function feeEntry(phone, jobId, n) {
    return state.drivers[phone]?.fees?.find((e) => e.key === feeKey(jobId, n)) || null;
  }
  const firstLine = (text) => String(text || "").split("\n").map((l) => l.trim()).find(Boolean) || "";
  // waived = ויתרת על העמלה: לא חוב ולא הכנסה (נשאר בהיסטוריה של הנהג)
  const activeFee = (e) => !e.cancelled && !e.waived && e.amount > 0;

  function recordFee(phone, job, r, n) {
    const amount = Number(r.fee) || 0;
    const list = feeList(phone);
    const key = feeKey(job.id, n);
    const old = list.find((e) => e.key === key);
    if (old) {
      // תודה שנשלחה שוב (למשל עם סכום אחר): הסכום מתעדכן, הסימון "שילם" נשאר
      Object.assign(old, { amount, cancelled: false, name: r.name || old.name });
      return old;
    }
    if (!amount) return null;
    const entry = {
      key, jobId: String(job.id), n, name: r.name || "נהג", phone: r.phone || "", jid: r.jid || "",
      route: firstLine(job.text).slice(0, 80), amount, at: now(), paidAt: 0, reminders: 0, remindedAt: 0,
    };
    list.push(entry);
    const cutoff = now() - FEE_KEEP_MS;
    driver(phone).fees = list.filter((e) => e.at > cutoff || !e.paidAt).slice(-FEE_MAX);
    return entry;
  }

  // "בסוף לא" אחרי שנשלחה תודה: העמלה לא נספרת. "ביצע" שוב מחזיר אותה
  function cancelFee(phone, job, n, cancelled) {
    const e = feeEntry(phone, job.id, n);
    if (e) e.cancelled = Boolean(cancelled);
  }

  const canRemind = (e) => activeFee(e) && !e.paidAt && (e.phone || e.jid) && now() - (e.remindedAt || e.at) >= REMIND_GAP_MS;
  const publicFee = (e) => ({
    key: e.key, jobId: e.jobId, n: e.n, name: e.name, phone: e.phone, route: e.route, amount: e.amount, at: e.at,
    paid: Boolean(e.paidAt), paidAt: e.paidAt || 0, reminders: e.reminders || 0, remindedAt: e.remindedAt || 0,
    canRemind: Boolean(canRemind(e)),
    receiptAt: e.receiptAt || 0, // שלח לך תמונה (אולי אישור העברה)
    method: e.method || "", waived: Boolean(e.waived), person: personKey(e),
    days: Math.floor((now() - e.at) / (24 * 60 * 60 * 1000)),
  });
  const monthOf = (ms) => dayOf(ms).slice(0, 7);
  const sum = (list) => Math.round(list.reduce((a, e) => a + e.amount, 0) * 100) / 100;

  // סיכום חודש ("2026-12"). ברירת מחדל: החודש הנוכחי
  function feeMonth(phone, month = monthOf(now())) {
    const fees = (state.drivers[phone]?.fees || []).filter((e) => activeFee(e) && monthOf(e.at) === month);
    const paid = fees.filter((e) => e.paidAt);
    const unpaid = fees.filter((e) => !e.paidAt);
    const days = Object.keys(state.drivers[phone]?.stats || {}).filter((day) => day.startsWith(month));
    // מי הביא הכי הרבה עמלות החודש
    const byName = new Map();
    for (const e of fees) {
      const k = e.phone || e.jid || e.name;
      const cur = byName.get(k) || { name: e.name, phone: e.phone, count: 0, total: 0 };
      cur.count++;
      cur.total = Math.round((cur.total + e.amount) * 100) / 100;
      byName.set(k, cur);
    }
    return {
      month,
      count: fees.length, total: sum(fees),
      paidCount: paid.length, paidSum: sum(paid),
      unpaidCount: unpaid.length, unpaidSum: sum(unpaid),
      top: [...byName.values()].sort((a, b) => b.total - a.total).slice(0, 5),
      publish: statsFor(phone, days),
    };
  }
  // החודש הקודם ("2026-11")
  function previousMonth(month = monthOf(now())) {
    const [y, m] = month.split("-").map(Number);
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  }

  // כל מי שלא שילם (החדש למעלה), ומי ששילם ב-30 הימים האחרונים
  function feesOf(phone) {
    const fees = (state.drivers[phone]?.fees || []).filter(activeFee);
    const unpaid = fees.filter((e) => !e.paidAt).sort((a, b) => b.at - a.at);
    const paid = fees.filter((e) => e.paidAt && now() - e.paidAt < 30 * 24 * 60 * 60 * 1000).sort((a, b) => b.paidAt - a.paidAt).slice(0, 30);
    return {
      unpaid: unpaid.map(publicFee),
      paid: paid.map(publicFee),
      unpaidCount: unpaid.length,
      unpaidSum: sum(unpaid),
      month: feeMonth(phone),
      previous: feeMonth(phone, previousMonth()),
      remindDays: getSettings(phone).remindDays,
    };
  }

  function findFee(phone, key) {
    const e = (state.drivers[phone]?.fees || []).find((x) => x.key === String(key) && activeFee(x));
    if (!e) throw new PublishError(404, "העמלה לא נמצאה");
    return e;
  }

  // מי שעוד לא שילם שלח לנהג בפרטי תמונה (או קובץ): כנראה אישור העברה.
  // מחזיר את העמלות הפתוחות שלו (עד 60 יום אחורה), או [] כשזה לא מישהו שחייב.
  // אותה התראה לא חוזרת תוך 10 דקות (כמה צילומים ברצף = התראה אחת)
  const RECEIPT_WINDOW_MS = 60 * 24 * 60 * 60 * 1000;
  function feeReceipt(phone, { senderPhone = "", jid = "" } = {}) {
    const byPhone = /^\d{9,13}$/.test(String(senderPhone)) ? String(senderPhone) : "";
    const byJid = jid ? String(jid).split(":")[0] : "";
    if (!byPhone && !byJid) return [];
    const open = (state.drivers[phone]?.fees || []).filter((e) => activeFee(e) && !e.paidAt && now() - e.at < RECEIPT_WINDOW_MS &&
      ((byPhone && e.phone === byPhone) || (byJid && e.jid && String(e.jid).split(":")[0] === byJid)));
    if (!open.length) return [];
    const fresh = open.some((e) => !e.receiptAt || now() - e.receiptAt > 10 * 60 * 1000);
    for (const e of open) e.receiptAt = now();
    save();
    return fresh ? open.sort((a, b) => b.at - a.at).map(publicFee) : [];
  }

  // שילם / לא שילם (סימון אצלך בלבד, בלי הודעה אליו). method: ביט / פייבוקס / מזומן / העברה (לא חובה)
  const PAID_METHODS = { bit: "ביט", paybox: "פייבוקס", cash: "מזומן", bank: "העברה" };
  const cleanMethod = (m) => (PAID_METHODS[m] ? m : Object.keys(PAID_METHODS).find((k) => PAID_METHODS[k] === m) || "");
  function markFeePaid(phone, key, paid = true, method = "") {
    const e = findFee(phone, key);
    e.paidAt = paid ? now() : 0;
    e.method = paid ? cleanMethod(method) : "";
    changed(phone);
    return feesOf(phone);
  }

  // ---------- חובות לפי נהג ----------
  // כל מי שקיבל ממך נסיעות: כמה חייב, ממתי, מה שילם. מזהה: המספר שלו, או ה-lid כשהמספר מוסתר
  function personKey(e) {
    if (e.phone) return e.phone;
    const lid = String(e.jid || "").split("@")[0].split(":")[0];
    return /^\d{6,}$/.test(lid) ? lid : `name:${e.name}`;
  }
  const isPerson = (key) => (e) => personKey(e) === String(key) || (e.phone && localNo(e.phone) === String(key));
  const localNo = (p) => (String(p).startsWith("972") ? `0${String(p).slice(3)}` : String(p));
  const DAY_MS = 24 * 60 * 60 * 1000;

  function personSummary(list) {
    const shown = list.filter((e) => !e.cancelled && e.amount > 0);
    const live = shown.filter((e) => !e.waived);
    const unpaid = live.filter((e) => !e.paidAt).sort((a, b) => a.at - b.at);
    const paid = live.filter((e) => e.paidAt);
    const last = [...shown].sort((a, b) => b.at - a.at)[0];
    return {
      key: personKey(last), name: last.name, phone: last.phone,
      unpaidCount: unpaid.length, unpaidSum: sum(unpaid),
      paidCount: paid.length, paidSum: sum(paid),
      waivedCount: shown.filter((e) => e.waived).length,
      oldestDays: unpaid.length ? Math.floor((now() - unpaid[0].at) / DAY_MS) : 0,
      lastAt: last.at,
      lastPaidAt: Math.max(0, ...paid.map((e) => e.paidAt)),
      receiptAt: Math.max(0, ...unpaid.map((e) => e.receiptAt || 0)),
      remindedAt: Math.max(0, ...unpaid.map((e) => e.remindedAt || 0)),
      canRemind: unpaid.some((e) => canRemind(e)) && unpaid.every((e) => now() - (e.remindedAt || 0) >= REMIND_GAP_MS),
      canContact: Boolean(last.phone || last.jid),
    };
  }

  // כל הנהגים: מי שחייב קודם (הכי הרבה כסף למעלה), אחריהם מי שסגר הכול (האחרון למעלה)
  function debtorsOf(phone) {
    const groups = new Map();
    for (const e of state.drivers[phone]?.fees || []) {
      if (e.cancelled || !(e.amount > 0)) continue;
      const k = personKey(e);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(e);
    }
    const people = [...groups.values()].map(personSummary);
    const owing = people.filter((p) => p.unpaidCount).sort((a, b) => b.unpaidSum - a.unpaidSum || b.oldestDays - a.oldestDays);
    const clear = people.filter((p) => !p.unpaidCount).sort((a, b) => b.lastAt - a.lastAt);
    return { owing, clear, owingCount: owing.length, owingSum: sum(owing.map((p) => ({ amount: p.unpaidSum }))) };
  }

  function personFees(phone, key) {
    const list = (state.drivers[phone]?.fees || []).filter((e) => !e.cancelled && e.amount > 0 && isPerson(key)(e));
    if (!list.length) throw new PublishError(404, "הנהג לא נמצא ברשימת העמלות");
    return list;
  }

  // כרטיס של נהג אחד: סיכום וכל העמלות שלו (הפתוחות קודם)
  function debtorOf(phone, key) {
    const list = personFees(phone, key);
    const fees = [...list].sort((a, b) => (Boolean(a.paidAt || a.waived) - Boolean(b.paidAt || b.waived)) || b.at - a.at);
    return { ...personSummary(list), fees: fees.slice(0, 40).map(publicFee) };
  }

  // סגירת חוב: כל מה שפתוח אצלו מסומן כשולם
  function settleDebtor(phone, key, method = "") {
    const open = personFees(phone, key).filter((e) => activeFee(e) && !e.paidAt);
    if (!open.length) throw new PublishError(409, "אין לו חוב פתוח");
    for (const e of open) {
      e.paidAt = now();
      e.method = cleanMethod(method);
    }
    changed(phone);
    return { settled: open.length, sum: sum(open), debtor: debtorOf(phone, key) };
  }

  // ויתור על עמלה אחת (on=false מחזיר אותה לחוב)
  function waiveFee(phone, key, on = true) {
    const e = (state.drivers[phone]?.fees || []).find((x) => x.key === String(key) && !x.cancelled);
    if (!e) throw new PublishError(404, "העמלה לא נמצאה");
    e.waived = Boolean(on);
    if (on) e.paidAt = 0;
    changed(phone);
    return { debtor: debtorOf(phone, personKey(e)), fees: feesOf(phone) };
  }

  // תזכורת אחת לאדם: נסיעה אחת, או כמה נסיעות עם סך הכול
  function reminderText(phone, e, all = [e]) {
    const s = getSettings(phone);
    const name = e.name && e.name !== "נהג" ? ` ${e.name}` : "";
    let text;
    if (all.length > 1) {
      text = `היי${name} 🙂\nרק תזכורת קטנה על העמלות מהנסיעות:`;
      text += all.map((x) => `\n• ${x.route || "נסיעה"} (${x.jobId}): ${money(x.amount)}`).join("");
      text += `\n💰 *סך הכול: ${money(sum(all))}*`;
    } else {
      text = `היי${name} 🙂\nרק תזכורת קטנה על העמלה מהנסיעה:`;
      if (e.route) text += `\n🚕 ${e.route}`;
      text += `\n🆔 נסיעה מספר ${e.jobId}`;
      text += `\n💰 *${money(e.amount)}*`;
    }
    const ways = PAY_METHODS.filter(([key]) => s.pay[key]).map(([key, label]) => `• ${label}: ${s.pay[key]}`);
    if (ways.length) text += `\n\n💳 *לתשלום:*\n${ways.join("\n")}`;
    text += `\n📸 אחרי ההעברה, שלח לי צילום מסך`;
    text += `\n\nאם כבר העברת, תודה רבה ותתעלם מההודעה 🙏`;
    return text;
  }

  async function sendReminder(phone, sock, e, all = [e]) {
    const target = e.phone ? `${e.phone}@s.whatsapp.net` : e.jid;
    await sock.sendMessage(target, { text: reminderText(phone, e, all) });
    for (const x of all) {
      x.reminders = (x.reminders || 0) + 1;
      x.remindedAt = now();
    }
  }

  // כל העמלות הפתוחות של אותו אדם (לתזכורת מרוכזת)
  const openOfPerson = (phone, e) => (state.drivers[phone]?.fees || [])
    .filter((x) => activeFee(x) && !x.paidAt && personKey(x) === personKey(e)).sort((a, b) => a.at - b.at);

  // תזכורת לנהג אחד על כל החוב שלו
  async function remindDebtor(phone, key) {
    const open = personFees(phone, key).filter((e) => activeFee(e) && !e.paidAt).sort((a, b) => a.at - b.at);
    if (!open.length) throw new PublishError(409, "אין לו חוב פתוח");
    const e = open.at(-1);
    if (!e.phone && !e.jid) throw new PublishError(409, "אין מספר שלו. פנה אליו בקבוצה.");
    if (open.some((x) => now() - (x.remindedAt || 0) < REMIND_GAP_MS) || !open.some(canRemind)) {
      throw new PublishError(429, "כבר הזכרת לו ב-12 השעות האחרונות. עדיף לחכות קצת 🙂");
    }
    const sock = getSock(phone);
    if (!sock) throw new PublishError(409, "הוואטסאפ שלך לא מחובר כרגע");
    await sendReminder(phone, sock, e, open);
    changed(phone);
    return { text: reminderText(phone, e, open), debtor: debtorOf(phone, key), fees: feesOf(phone) };
  }

  // תזכורת עדינה מהוואטסאפ שלך, למי שלא שילם
  async function remindFee(phone, key) {
    const e = findFee(phone, key);
    if (e.paidAt) throw new PublishError(409, `${e.name} כבר סומן ששילם`);
    if (!e.phone && !e.jid) throw new PublishError(409, "אין מספר שלו. פנה אליו בקבוצה.");
    if (!canRemind(e)) throw new PublishError(429, "כבר הזכרת לו ב-12 השעות האחרונות. עדיף לחכות קצת 🙂");
    const sock = getSock(phone);
    if (!sock) throw new PublishError(409, "הוואטסאפ שלך לא מחובר כרגע");
    const all = openOfPerson(phone, e);
    await sendReminder(phone, sock, e, all.length ? all : [e]);
    changed(phone);
    return { fees: feesOf(phone), text: reminderText(phone, e, all.length ? all : [e]) };
  }

  // תזכורת לכל מי שלא שילם (מי שקיבל תזכורת ב-12 השעות האחרונות מדולג). olderThanDays: רק עמלות ותיקות
  async function remindAll(phone, { olderThanDays = 0, auto = false } = {}) {
    const minAge = olderThanDays * 24 * 60 * 60 * 1000;
    // הודעה אחת לכל אדם, עם כל מה שפתוח אצלו
    const seen = new Set();
    const due = (state.drivers[phone]?.fees || [])
      .filter((e) => canRemind(e) && now() - e.at >= minAge && (!auto || !e.reminders))
      .filter((e) => !openOfPerson(phone, e).some((x) => now() - (x.remindedAt || 0) < REMIND_GAP_MS))
      .reverse()
      .filter((e) => !seen.has(personKey(e)) && seen.add(personKey(e)))
      .slice(0, 20);
    if (!due.length) return { sent: 0, failed: 0, fees: feesOf(phone) };
    const sock = getSock(phone);
    if (!sock) throw new PublishError(409, "הוואטסאפ שלך לא מחובר כרגע");
    let sent = 0;
    let failed = 0;
    for (const [i, e] of due.entries()) {
      if (i) await sleep(1500 + Math.floor(random() * 1500));
      try {
        const all = auto ? [e] : openOfPerson(phone, e);
        await sendReminder(phone, sock, e, all.length ? all : [e]);
        if (auto) e.autoReminded = true;
        sent++;
      } catch (err) {
        failed++;
        onError(err);
      }
    }
    changed(phone);
    return { sent, failed, fees: feesOf(phone) };
  }

  // פעם ביום (index.js): נהגים שהפעילו תזכורת אוטומטית. כל עמלה מקבלת לכל היותר תזכורת אוטומטית אחת,
  // ורק אם עוד לא שלחת לו תזכורת בעצמך. נהג שהוואטסאפ שלו לא מחובר מדולג
  async function autoRemindTick() {
    const out = [];
    for (const phone of Object.keys(state.drivers || {})) {
      const days = getSettings(phone).remindDays;
      if (!days || !getSock(phone)) continue;
      try {
        const { sent } = await remindAll(phone, { olderThanDays: days, auto: true });
        if (sent) out.push({ phone, sent });
      } catch (err) {
        onError(err);
      }
    }
    return out;
  }

  // "נ" לשאר המבקשים: הנסיעה כבר נתפסה. לכל מי שביקש חוץ ממי שקיבל / ביצע, פעם אחת לכל מבקש.
  // בפרטי, מהוואטסאפ של הנהג. כשביקש בקבוצה, עם ציטוט של הבקשה שלו (שידע על איזו נסיעה)
  const takenTargets = (job) => job.requesters.filter((r) => !["given", "done"].includes(r.status) && !r.dismissed && !r.takenAt && (r.phone || r.jid));
  async function sendTaken(phone, id) {
    const job = findJob(phone, id);
    if (!job.requesters.some((r) => ["given", "done"].includes(r.status))) {
      throw new PublishError(409, "עוד לא נתת את הנסיעה לאף אחד. קודם *תן לו*, ואז \"נ\" לשאר.");
    }
    const targets = takenTargets(job);
    if (!targets.length) return { job: publicJob(job), sent: 0, failed: 0 };
    const sock = getSock(phone);
    if (!sock) throw new PublishError(409, "הוואטסאפ שלך לא מחובר כרגע");
    let sent = 0;
    let failed = 0;
    for (const [i, r] of targets.entries()) {
      if (i) await sleep(1200 + Math.floor(random() * 800));
      try {
        const quoted = r.groupJid && r.msgId
          ? { key: { remoteJid: r.groupJid, id: r.msgId, fromMe: false, participant: r.jid || undefined }, message: { conversation: r.text || "ת" } }
          : null;
        const text = quoted ? "נ" : `נ\n🚕 ${String(job.text || "").split("\n").map((l) => l.trim()).filter(Boolean)[0] || ""}`.trim();
        await sock.sendMessage(targetOf(r), { text }, quoted ? { quoted } : undefined);
        r.takenAt = now();
        sent++;
      } catch (err) {
        failed++;
        onError(err);
      }
    }
    changed(phone);
    return { job: publicJob(job), sent, failed };
  }

  // למי לפתוח צ'אט באפליקציה
  function contactOf(phone, id, n) {
    const job = findJob(phone, id);
    const r = findRequester(job, n);
    return { jid: targetOf(r), name: r.name };
  }

  // הקבוצות שהמבקש משותף בהן עם הנהג. "sent": הנסיעה הזו נשלחה לשם (כנראה משם הוא הגיע).
  // שליפת כל הקבוצות היא פעולת רשת: נשמרת 10 דקות לכל נהג, ובקשה אחת בכל פעם
  const groupsFetch = new Map(); // phone -> { at, all } | { promise }
  async function allGroupsOf(phone) {
    const hit = groupsFetch.get(phone);
    if (hit?.all && now() - hit.at < 10 * 60 * 1000) return hit.all;
    if (hit?.promise) return hit.promise;
    const sock = getSock(phone);
    if (!sock?.groupFetchAllParticipating) throw new PublishError(409, "הוואטסאפ שלך לא מחובר כרגע");
    let timer;
    const promise = Promise.race([
      sock.groupFetchAllParticipating(),
      new Promise((resolve, reject) => { timer = setTimeout(() => reject(new PublishError(504, "וואטסאפ לא ענה. נסה שוב עוד רגע.")), 18000); }),
    ]).then((all) => {
      groupsFetch.set(phone, { at: now(), all });
      return all;
    }, (err) => {
      if (hit?.all) groupsFetch.set(phone, hit); else groupsFetch.delete(phone);
      throw err;
    }).finally(() => clearTimeout(timer));
    groupsFetch.set(phone, { ...(hit || {}), promise });
    return promise;
  }

  async function sharedGroups(phone, id, n) {
    const job = findJob(phone, id);
    const r = findRequester(job, n);
    const sentIds = new Set(job.groups.filter((g) => g.status === "sent").map((g) => g.id));
    const groups = groupsWithPerson(await allGroupsOf(phone), r)
      .map((g) => ({ ...g, sent: sentIds.has(g.id) }))
      .sort((a, b) => (b.sent - a.sent) || a.name.localeCompare(b.name, "he", { numeric: true }));
    return { job: publicJob(job), requester: publicJob(job).requesters[Number(n) - 1], groups };
  }

  // ---------- סנכרון מרשימות בוואטסאפ (labels) ----------
  // תוספת והסרה מתעדכנות לבד. רשימה שנמחקה או ששמה שונה: שואלים לפני שמוחקים.
  // בפעם הראשונה, כשבבוט כבר יש קבוצות ברשימה: שואלים אם להחליף, להוסיף או לא לגעת.

  // רשימה מסונכרנת מתווית: משלימים מהתווית עד המקסימום הנוכחי (בסוף, בלי לשנות את הסדר הקיים)
  function refillFromLabels(phone) {
    const d = driver(phone);
    const max = maxGroupsFor(phone);
    let filled = 0;
    for (const [no, list] of Object.entries(d.lists || {})) {
      if (list?.source !== "whatsapp" || !list.labelId || String(list.labelId).startsWith("ignored:")) continue;
      const groups = list.groups || [];
      if (groups.length >= max) continue;
      const missing = labelGroups(d, list.labelId, groupName).filter((g) => !groups.some((x) => x.id === g.id));
      if (!missing.length) continue;
      list.groups = [...groups, ...missing].slice(0, max);
      list.updatedAt = now();
      filled++;
    }
    return filled;
  }

  function labelGroups(d, labelId, groupNames) {
    return (d.assoc[labelId] || []).filter((id) => id.endsWith("@g.us")).map((id) => ({ id, name: groupNames(id) }));
  }

  function onLabelEdit(phone, label, groupNames = () => "קבוצה") {
    if (!label?.id) return;
    const d = driver(phone);
    const id = String(label.id);
    const before = d.labels[id];
    d.labels[id] = { name: String(label.name ?? before?.name ?? ""), deleted: Boolean(label.deleted) };
    const wasNo = before ? listNoForName(before.name) : 0;
    const isNo = label.deleted ? 0 : listNoForName(d.labels[id].name);
    save();
    // רשימה מקושרת נמחקה או קיבלה שם אחר
    if (wasNo && wasNo !== isNo && driver(phone).lists[wasNo]?.labelId === id && getLists(phone)[wasNo - 1].groups.length) {
      d.pendingAsk[`delete${wasNo}`] = { kind: "delete", no: wasNo, labelId: id };
      save();
      emit(phone, { type: "list-ask-delete", no: wasNo, name: LIST_NAMES[wasNo - 1], reason: label.deleted ? "deleted" : "renamed", newName: d.labels[id].name });
    }
    if (isNo && isNo !== wasNo) linkLabel(phone, isNo, id, groupNames);
  }

  // רשימה חדשה בוואטסאפ: הקבוצות מגיעות אחת אחת אחרי השם, ולכן מחכים רגע ואז מחליטים
  const linkTimers = new Map(); // phone|no -> timer
  function linkLabel(phone, no, labelId, groupNames) {
    const d = driver(phone);
    const list = d.lists[no];
    if (list?.labelId === labelId || list?.labelId === `ignored:${labelId}`) return;
    if (d.pendingAsk[`merge${no}`]?.labelId === labelId) return;
    const key = `${phone}|${no}`;
    if (linkTimers.has(key)) return;
    const timer = setTimeout(() => {
      linkTimers.delete(key);
      try {
        decideLink(phone, no, labelId, groupNames);
      } catch (err) {
        onError(err);
      }
    }, limits.syncDebounceMs);
    timer.unref?.();
    linkTimers.set(key, timer);
  }

  function decideLink(phone, no, labelId, groupNames) {
    const d = driver(phone);
    if (d.labels[labelId]?.deleted || listNoForName(d.labels[labelId]?.name) !== no) return;
    const list = d.lists[no];
    const existing = getLists(phone)[no - 1].groups;
    const fromWa = labelGroups(d, labelId, groupNames);
    if (existing.length && list?.source !== "whatsapp") {
      d.pendingAsk[`merge${no}`] = { kind: "merge", no, labelId };
      save();
      emit(phone, { type: "list-ask-merge", no, name: LIST_NAMES[no - 1], botCount: existing.length, waCount: fromWa.length });
      return;
    }
    d.lists[no] = { groups: fromWa.slice(0, maxGroupsFor(phone)), source: "whatsapp", labelId, updatedAt: now() };
    changed(phone);
    emit(phone, { type: "list-synced", no, name: LIST_NAMES[no - 1], linked: true, added: [], removed: [],
      overflow: fromWa.length > maxGroupsFor(phone), groups: d.lists[no].groups });
  }

  function onLabelAssociation(phone, { type, association } = {}, groupNames = () => "קבוצה") {
    if (!association || association.type !== "label_jid") return;
    const chatId = String(association.chatId || "");
    const labelId = String(association.labelId || "");
    if (!chatId || !labelId) return;
    const d = driver(phone);
    const set = new Set(d.assoc[labelId] || []);
    if (type === "add") set.add(chatId);
    else set.delete(chatId);
    d.assoc[labelId] = [...set];
    save();
    if (!chatId.endsWith("@g.us")) return;
    const no = listNoForName(d.labels[labelId]?.name);
    if (!no || d.labels[labelId]?.deleted) return;
    const list = d.lists[no];
    if (list?.labelId !== labelId) {
      linkLabel(phone, no, labelId, groupNames);
      return;
    }
    const groups = list.groups || [];
    const notice = pendingNotice(phone, no);
    if (type === "add" && !groups.some((g) => g.id === chatId)) {
      if (groups.length >= maxGroupsFor(phone)) {
        notice.overflow = true;
      } else {
        groups.push({ id: chatId, name: groupNames(chatId) });
        notice.added.push(groupNames(chatId));
      }
    } else if (type !== "add" && groups.some((g) => g.id === chatId)) {
      list.groups = groups.filter((g) => g.id !== chatId);
      notice.removed.push(groupNames(chatId));
    } else {
      return;
    }
    list.groups = list.groups || groups;
    list.updatedAt = now();
    changed(phone);
    scheduleSyncNotice(phone, no);
  }

  const notices = new Map(); // phone|no -> { added, removed, linked, overflow }
  function pendingNotice(phone, no) {
    const key = `${phone}|${no}`;
    if (!notices.has(key)) notices.set(key, { added: [], removed: [], linked: false, overflow: false });
    return notices.get(key);
  }

  // כמה שינויים ברצף = הודעה אחת
  function scheduleSyncNotice(phone, no, extra = {}) {
    const key = `${phone}|${no}`;
    const notice = pendingNotice(phone, no);
    Object.assign(notice, extra);
    clearTimeout(syncTimers.get(key));
    const timer = setTimeout(() => {
      syncTimers.delete(key);
      notices.delete(key);
      emit(phone, { type: "list-synced", no, name: LIST_NAMES[no - 1], ...notice, groups: getLists(phone)[no - 1].groups });
    }, limits.syncDebounceMs);
    timer.unref?.();
    syncTimers.set(key, timer);
  }

  // תשובה לשאלה: merge -> replace | add | keep. delete -> yes | no
  function answer(phone, kind, no, choice, groupNames = () => "קבוצה") {
    const d = driver(phone);
    const ask = d.pendingAsk[`${kind}${no}`];
    if (!ask) throw new PublishError(404, "אין שאלה פתוחה על הרשימה הזו");
    delete d.pendingAsk[`${kind}${no}`];
    const list = d.lists[no] || { groups: [] };
    if (kind === "merge") {
      const fromWa = labelGroups(d, ask.labelId, groupNames);
      if (choice === "replace") d.lists[no] = { groups: fromWa.slice(0, maxGroupsFor(phone)), source: "whatsapp", labelId: ask.labelId, updatedAt: now() };
      else if (choice === "add") {
        const merged = [...list.groups];
        for (const g of fromWa) if (!merged.some((x) => x.id === g.id)) merged.push(g);
        d.lists[no] = { groups: merged.slice(0, maxGroupsFor(phone)), source: "whatsapp", labelId: ask.labelId, updatedAt: now() };
      } else {
        // לא לגעת: הרשימה בבוט נשארת, ושינויים בוואטסאפ לא יעדכנו אותה
        d.lists[no] = { ...list, labelId: `ignored:${ask.labelId}` };
      }
    } else if (kind === "delete") {
      if (choice === "yes") d.lists[no] = { groups: [], source: "", updatedAt: now() };
      else d.lists[no] = { ...list, labelId: "", source: "bot" };
    }
    changed(phone);
    return getLists(phone)[no - 1];
  }

  function shutdown() {
    for (const job of state.jobs) if (["sending", "queued"].includes(job.state)) job.state = "paused";
    for (const t of [...syncTimers.values(), ...linkTimers.values()]) clearTimeout(t);
    flush();
  }

  // רשימות מוואטסאפ שנחתכו במגבלה הישנה (25) מושלמות מהתווית בעלייה
  try {
    let filled = 0;
    for (const phone of Object.keys(state.drivers || {})) filled += refillFromLabels(phone);
    if (filled) save();
  } catch (err) {
    onError(err);
  }

  return {
    getLists, setList, setListTitle, editList,
    moveGroup, addGroups, removeGroup, transferGroup, listsOfGroup, history, undo, speedLimits, maxGroupsFor,
    start, republish, resume, stop, give, setOutcome, dismiss, edit, setPrice, archive, close,
    getSettings, setSettings, sendThanks, thanksText: (phone, id, n) => {
      const job = findJob(phone, id);
      return thanksText(phone, job, findRequester(job, n));
    },
    // דוגמה להגדרות: כך תיראה הודעת התודה
    previewThanks: (phone) => thanksText(phone, { phone, id: "4821", text: "שמש ים 180\nרמה ד לגבעת שאול", price: 180 }, { name: "יוסי" }),
    defaultTemplate,
    templateFields: FIELDS,
    contactOf, sharedGroups, sendTaken,
    feesOf, feeMonth, previousMonth, feeReceipt,
    debtorsOf, debtorOf, settleDebtor, waiveFee, remindDebtor, paidMethods: PAID_METHODS,
    // נהגים שיש להם עמלות רשומות (לסיכום החודשי)
    feeDrivers: () => Object.keys(state.drivers || {}).filter((p) => state.drivers[p]?.fees?.length), markFeePaid, remindFee, remindAll, autoRemindTick,
    feeReminderText: (phone, key) => reminderText(phone, findFee(phone, key)),
    jobs: jobsOf, job: (phone, id) => publicJob(findJob(phone, id)),
    statsFor,
    isOwnPublished, repliesToMine, noteGroupText, onGroupMessage, onPrivateMessage,
    onLabelEdit, onLabelAssociation, answer,
    flush, shutdown,
    _state: state,
  };
}

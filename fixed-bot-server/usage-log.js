// usage-log.js - מעקב אמיתי אחרי השימוש, למסך הניתוח באתר.
// - חיפושים: מתי התחיל, מתי נגמר, כמה נסיעות הגיעו בזמנו וכמה ביקש. נדגם כל דקה מהחיפושים הפעילים.
// - מונים יומיים: הודעות שנסרקו, נשלחו, נפסלו, כפולות, פקודות.
// - שעות: כמה נסיעות נשלחו וכמה חיפושים התחילו בכל שעה (שעון ישראל).
// - אפליקציה: גרסה ושימוש אחרון לכל נהג.
// הכול נשמר בקובץ אחד, 60 יום אחורה.
import fs from "node:fs";
import path from "node:path";

const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 60;
const MAX_SESSIONS = 8000;
// בלי דגימה יותר מזה (השרת עלה מחדש, או נפל): החיפוש נחשב נגמר בדגימה האחרונה
const GAP_MS = 5 * 60 * 1000;

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" });
const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", hourCycle: "h23" });
export const israelDay = (ms) => dayFmt.format(new Date(ms));
export const israelHour = (ms) => Number(hourFmt.format(new Date(ms))) % 24;

/** חתימה של החיפושים: שינוי בחיפושים = חיפוש חדש */
export function searchSignature(state) {
  const list = Array.isArray(state?.searches) && state.searches.length ? state.searches : state?.active ? [state] : [];
  return list.map((s) => `${s.mode || ""}|${s.origin || ""}|${s.destination || ""}`).sort().join(";");
}

export function searchKind(s) {
  if (!s) return "from";
  if (s.mode === "internal") return "internal";
  if (s.mode === "reduce") return "reduce";
  if (s.mode === "near") return "near";
  if (s.mode === "to") return "to";
  if (s.mode === "route" || s.destination) return "route";
  return "from";
}

export function createUsageLog({ file, now = Date.now, onError = console.error } = {}) {
  const state = load();

  function load() {
    try {
      if (file && fs.existsSync(file)) {
        const data = JSON.parse(fs.readFileSync(file, "utf8"));
        return { sessions: data.sessions || [], daily: data.daily || {}, hourly: data.hourly || {}, apps: data.apps || {}, seq: data.seq || 0 };
      }
    } catch (err) {
      onError(err);
    }
    return { sessions: [], daily: {}, hourly: {}, apps: {}, seq: 0 };
  }

  let timer = null;
  function save() {
    if (!file || timer) return;
    timer = setTimeout(flush, 5000);
    timer.unref?.();
  }
  function flush() {
    clearTimeout(timer);
    timer = null;
    if (!file) return;
    try {
      prune();
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(state));
      fs.renameSync(`${file}.tmp`, file);
    } catch (err) {
      onError(err);
    }
  }
  function prune() {
    const cutoff = now() - KEEP_DAYS * DAY_MS;
    state.sessions = state.sessions.filter((s) => (s.endedAt || s.lastSeen || s.startedAt) > cutoff).slice(-MAX_SESSIONS);
    const oldDay = israelDay(cutoff);
    for (const key of ["daily", "hourly"]) for (const day of Object.keys(state[key])) if (day < oldDay) delete state[key][day];
  }

  const openOf = (phone) => {
    for (let i = state.sessions.length - 1; i >= 0; i--) {
      const s = state.sessions[i];
      if (s.phone === phone && !s.endedAt) return s;
    }
    return null;
  };

  function hourSlot(ms) {
    const day = israelDay(ms);
    state.hourly[day] ||= Array.from({ length: 24 }, () => ({ rides: 0, searches: 0 }));
    return state.hourly[day][israelHour(ms)];
  }

  function close(session, at) {
    session.endedAt = Math.max(session.startedAt, at);
  }

  /**
   * דגימה של כל החיפושים (כל דקה). phone -> מצב החיפוש כמו ב-users-manager.
   * חיפוש שהשתנה נסגר ונפתח חדש. חיפוש שנעצר נסגר.
   */
  function sample(allSearches = {}) {
    const t = now();
    const seen = new Set();
    for (const [phone, st] of Object.entries(allSearches)) {
      seen.add(phone);
      const open = openOf(phone);
      const sig = st?.active ? searchSignature(st) : "";
      if (open && (open.lastSeen || open.startedAt) < t - GAP_MS) close(open, open.lastSeen || open.startedAt);
      const current = openOf(phone);
      if (current && (!sig || current.sig !== sig)) close(current, t);
      if (!sig) continue;
      const live = openOf(phone);
      if (live) {
        live.lastSeen = t;
        continue;
      }
      const list = Array.isArray(st.searches) && st.searches.length ? st.searches : [st];
      state.seq += 1;
      state.sessions.push({
        id: state.seq,
        phone,
        sig,
        searches: list.map((s) => ({ text: String(s.displayText || "").slice(0, 80), mode: s.mode || "", kind: searchKind(s), origin: s.origin || "", destination: s.destination || "" })),
        startedAt: t,
        lastSeen: t,
        endedAt: null,
        rides: 0,
        claims: 0,
      });
      hourSlot(t).searches += 1;
    }
    // נהג שכבר לא ברשימה בכלל: החיפוש שלו נגמר
    for (const s of state.sessions) if (!s.endedAt && !seen.has(s.phone)) close(s, t);
    save();
  }

  function count(kind, n = 1) {
    const day = israelDay(now());
    state.daily[day] ||= { scanned: 0, sent: 0, rejected: 0, duplicates: 0, commands: 0 };
    state.daily[day][kind] = (state.daily[day][kind] || 0) + n;
    save();
  }

  /** נסיעה שנשלחה לנהג */
  function ride(phone) {
    const t = now();
    const open = openOf(phone);
    if (open) open.rides += 1;
    hourSlot(t).rides += 1;
    count("sent");
  }

  function claim(phone) {
    const open = openOf(phone);
    if (open) open.claims += 1;
    save();
  }

  /** בקשה מהאפליקציה: גרסה ושימוש אחרון */
  function app(phone, version) {
    const t = now();
    const a = (state.apps[phone] ||= { firstAt: t, lastAt: 0, version: "", days: [] });
    const changed = (version && a.version !== version) || t - a.lastAt > 60 * 1000;
    if (version) a.version = String(version).slice(0, 20);
    a.lastAt = t;
    const day = israelDay(t);
    if (!a.days.includes(day)) a.days = [...a.days, day].slice(-KEEP_DAYS);
    if (changed) save();
  }

  // ---------- סיכומים למסך הניתוח ----------
  const minutes = (s, t) => Math.max(0, Math.round(((s.endedAt || Math.max(s.lastSeen || 0, t)) - s.startedAt) / 60000));

  function sessionsSince(since, phone = null) {
    return state.sessions.filter((s) => (s.endedAt || now()) >= since && (!phone || s.phone === phone));
  }

  function daily(days) {
    const t = now();
    return Array.from({ length: days }, (_, i) => {
      const ms = t - (days - 1 - i) * DAY_MS;
      const day = israelDay(ms);
      return { date: day, ...{ scanned: 0, sent: 0, rejected: 0, duplicates: 0, commands: 0 }, ...(state.daily[day] || {}) };
    });
  }

  function hourly(days, phone = null) {
    const out = Array.from({ length: 24 }, (_, h) => ({ hour: `${String(h).padStart(2, "0")}:00`, ridesCount: 0, searchesCount: 0 }));
    const since = now() - days * DAY_MS;
    if (!phone) {
      const firstDay = israelDay(since);
      for (const [day, slots] of Object.entries(state.hourly)) {
        if (day < firstDay) continue;
        slots.forEach((s, h) => {
          out[h].ridesCount += s.rides || 0;
          out[h].searchesCount += s.searches || 0;
        });
      }
      return out;
    }
    // לנהג אחד: לפי החיפושים שלו (התחלות) והנסיעות שהגיעו בזמנם
    for (const s of sessionsSince(since, phone)) {
      out[israelHour(s.startedAt)].searchesCount += 1;
      out[israelHour(s.startedAt)].ridesCount += s.rides || 0;
    }
    return out;
  }

  /** סיכום לנהג: חיפושים, זמן חיפוש, ממוצע, נסיעות, בקשות, ימי פעילות, אפליקציה */
  function driver(phone, days) {
    const t = now();
    const since = t - days * DAY_MS;
    const list = sessionsSince(since, phone);
    const total = list.reduce((sum, s) => sum + minutes(s, t), 0);
    const activeDays = new Set(list.map((s) => israelDay(s.startedAt)));
    const last = state.sessions.filter((s) => s.phone === phone).at(-1) || null;
    const a = state.apps[phone] || null;
    return {
      sessions: list,
      totalSearches: list.length,
      activeMinutes: total,
      avgSearchMinutes: list.length ? Math.round(total / list.length) : 0,
      ridesReceived: list.reduce((sum, s) => sum + (s.rides || 0), 0),
      claims: list.reduce((sum, s) => sum + (s.claims || 0), 0),
      activeDays: activeDays.size,
      avgMinutesPerDay: activeDays.size ? Math.round(total / activeDays.size) : 0,
      lastSearchAt: last ? last.endedAt || last.lastSeen || last.startedAt : 0,
      searching: Boolean(last && !last.endedAt),
      appVersion: a?.version || "",
      appLastAt: a?.lastAt || 0,
      appDays: a ? a.days.filter((d) => d >= israelDay(since)).length : 0,
    };
  }

  return { sample, count, ride, claim, app, daily, hourly, driver, sessionsSince, minutes, flush, _state: state };
}

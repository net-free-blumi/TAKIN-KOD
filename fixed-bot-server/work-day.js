// האם להציע חיפוש יומי: רק ראשון-חמישי, ולא בערב חג / חג (בישראל). החישוב לפי הלוח העברי המובנה, בלי ספריות.
const YOM_TOV = { Tishri: [1, 2, 10, 15, 22], Nisan: [15, 21], Sivan: [6] };

function hebrewParts(date) {
  const p = new Intl.DateTimeFormat("en-u-ca-hebrew", { timeZone: "Asia/Jerusalem", day: "numeric", month: "long" }).formatToParts(date);
  return { day: Number(p.find((x) => x.type === "day").value), month: p.find((x) => x.type === "month").value };
}

export function isYomTov(date) {
  const { day, month } = hebrewParts(date);
  return (YOM_TOV[month] || []).includes(day);
}

// שבת או חג, כולל הכניסה (מ-15:00 בערב) והיציאה (עד 20:00). גס בכוונה: עדיף לשתוק קצת יותר
export function isShabbatOrYomTov(now = new Date()) {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(now).split("-").map(Number);
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jerusalem", hour: "2-digit", hourCycle: "h23" }).format(now));
  const today = new Date(Date.UTC(y, m - 1, d, 12));
  const holy = (date) => date.getUTCDay() === 6 || isYomTov(date);
  return (holy(today) && hour < 20) || (hour >= 15 && holy(new Date(today.getTime() + 86400000)));
}

// ב-20:50 ערב חג כבר נכנס החג, ובמוצאי חג הוא כבר יצא. לכן בודקים אם מחר חג.
export function shouldAskDailySearch(now = new Date()) {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(now).split("-").map(Number);
  const today = new Date(Date.UTC(y, m - 1, d, 12));
  const dow = today.getUTCDay(); // 0=ראשון ... 5=שישי, 6=שבת
  if (dow === 5 || dow === 6) return false;
  const tomorrow = new Date(today.getTime() + 86400000);
  if (isYomTov(tomorrow)) return false;
  return true;
}

// בצהריים (13:30) בודקים את היום עצמו: ראשון-חמישי, ולא בחג
export function shouldAskNoonSearch(now = new Date()) {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(now).split("-").map(Number);
  const today = new Date(Date.UTC(y, m - 1, d, 12));
  const dow = today.getUTCDay();
  if (dow === 5 || dow === 6) return false;
  return !isYomTov(today);
}

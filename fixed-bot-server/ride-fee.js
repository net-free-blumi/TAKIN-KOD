// ride-fee.js - העמלה ("תותים") שהסדרן לוקח מנסיעה. פונקציות טהורות בלבד.
// נשמר על הנסיעה כ-fee: { pct } באחוזים מהמחיר, { amount } בשקלים, או { none: true } בלי עמלה.
// בלי fee = עוד לא נשאל, נספר כאפס. עמלה באחוזים מחושבת מהמחיר, גם כשהמחיר נקבע אחרי.

export const DEFAULT_FEE_PCT = 12;

const round = (n) => Math.round(n * 100) / 100;

function feeError(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

/** fee מהאפליקציה או מהבוט. null = מחיקת העמלה (עוד לא נקבעה). זורק שגיאה על ערך לא תקין */
export function cleanFee(value) {
  if (value === null || value === "") return null;
  if (typeof value !== "object" || Array.isArray(value)) throw feeError("העמלה לא תקינה");
  if (value.none === true) return { none: true };
  if (value.pct !== undefined && value.pct !== null && value.pct !== "") {
    const pct = Number(value.pct);
    if (!(pct > 0 && pct <= 100)) throw feeError("אחוז העמלה צריך להיות בין 0 ל-100");
    return { pct: round(pct) };
  }
  if (value.amount !== undefined && value.amount !== null && value.amount !== "") {
    const amount = Number(value.amount);
    if (!(amount >= 0 && amount <= 10000)) throw feeError("סכום העמלה לא תקין");
    return amount === 0 ? { none: true } : { amount: round(amount) };
  }
  throw feeError("העמלה לא תקינה");
}

/** אחוז ברירת המחדל של הנהג */
export function defaultPct(value) {
  const pct = Number(value);
  return pct > 0 && pct <= 100 ? round(pct) : DEFAULT_FEE_PCT;
}

/** כמה שקלים יורדים מהנסיעה. אחוזים בלי מחיר = 0 עד שיהיה מחיר */
export function feeOf(ride) {
  const fee = ride?.fee;
  if (!fee || fee.none) return 0;
  if (fee.pct) return round(((Number(ride.price) || 0) * fee.pct) / 100);
  return round(Number(fee.amount) || 0);
}

/** תיאור קצר: "12% (18 ₪)", "20 ₪", "בלי עמלה" */
export function feeLabel(ride) {
  const fee = ride?.fee;
  if (!fee) return "";
  if (fee.none) return "בלי עמלה";
  if (fee.amount) return `${fee.amount} ₪`;
  const price = Number(ride.price) || 0;
  return price ? `${fee.pct}% (${feeOf(ride)} ₪)` : `${fee.pct}%`;
}

/**
 * מה שהנהג הקליד: "15%", "15 אחוז", "20", "20 ₪", "20 שקל", "בלי", "0".
 * מספר בלי סימן = שקלים. מחזיר fee או null כשזה לא סכום.
 */
export function parseFeeInput(text) {
  const raw = String(text ?? "").trim();
  if (/^(?:בלי|אין|ללא|דלג|0)$/.test(raw)) return { none: true };
  const m = raw.match(/^(\d{1,5}(?:[.,]\d{1,2})?)\s*(%|אחוז(?:ים)?|₪|ש"ח|ש״ח|שח|שקל(?:ים)?)?$/);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  const pct = m[2] === "%" || /^אחוז/.test(m[2] || "");
  try {
    return cleanFee(pct ? { pct: n } : { amount: n });
  } catch {
    return null;
  }
}

/** מוסיף לסכום: הכנסה, עמלות ונטו */
export function addRideMoney(bucket, ride) {
  bucket.count += 1;
  bucket.income += Number(ride.price) || 0;
  bucket.fee = (bucket.fee || 0) + feeOf(ride);
}

export function finishMoney(bucket) {
  bucket.income = round(bucket.income);
  bucket.fee = round(bucket.fee || 0);
  bucket.net = round(bucket.income - bucket.fee);
  return bucket;
}

// מטמון בזיכרון למפתחות ההצפנה של וואטסאפ (makeCacheableSignalKeyStore של Baileys).
//
// למה לא NodeCache: בכל set הוא מחשב "גודל משוער" של הערך (roughSizeOfObject) רק לסטטיסטיקה,
// בסריקה ריבועית (objectList.includes). מפתחות קבוצה (sender-key) הם אובייקטים גדולים,
// ונמדד בפרופיל בשרת: 59% מכל זמן המעבד של הבוט הלך לחישוב הזה, ועיכוב של כשנייה בעיבוד הודעות.
// כאן: Map עם תפוגה, בלי חישובי גודל. Baileys קורא רק get / set / del / flushAll.

export function createKeyCache({ ttlMs = 60 * 60 * 1000, sweepMs = 5 * 60 * 1000, now = Date.now } = {}) {
  const items = new Map(); // key -> { value, until }

  let sweptAt = now();
  const sweep = () => {
    const t = now();
    sweptAt = t;
    for (const [key, item] of items) if (item.until <= t) items.delete(key);
  };
  // ניקוי בתוך set ולא בטיימר: טיימר היה מחזיק בזיכרון את המטמון של כל חיבור ישן אחרי התחברות מחדש

  return {
    get(key) {
      const item = items.get(String(key));
      if (!item) return undefined;
      if (item.until <= now()) {
        items.delete(String(key));
        return undefined;
      }
      return item.value;
    },
    set(key, value) {
      items.set(String(key), { value, until: now() + ttlMs });
      if (now() - sweptAt >= sweepMs) sweep();
      return true;
    },
    del(keys) {
      let removed = 0;
      for (const key of Array.isArray(keys) ? keys : [keys]) if (items.delete(String(key))) removed++;
      return removed;
    },
    flushAll() {
      items.clear();
    },
    sweep,
    get size() {
      return items.size;
    },
  };
}

// טלגרם שולח הודעות חדשות (למשל של דרייבוט) כ"לא נתמכות" לספרייה שמכירה רק שכבה ישנה.
// GramJS (גם הגרסה האחרונה ב-npm) נעצר בשכבה 198, אז כאן נטענת סכמה חדשה (telegram-layer/api.tl, מ-Telegram Desktop)
// במקום הסכמה הישנה, לפני שהספרייה נטענת. TG_OLD_LAYER=1 מחזיר לסכמה של הספרייה בלי שינוי קוד
import { createRequire, Module } from "node:module";
import { readFileSync } from "node:fs";

const require = createRequire(import.meta.url);
let applied = null;

export function telegramLayerSchema() {
  const text = readFileSync(new URL("./telegram-layer/api.tl", import.meta.url), "utf8");
  const layer = Number(/^\/\/ LAYER (\d+)\s*$/m.exec(text)?.[1]);
  return { text, layer };
}

/** לפני import("telegram"): מחליף את הסכמה במטמון של require. מחזיר את מספר השכבה, או null */
export function useNewTelegramLayer() {
  if (applied !== null) return applied || null;
  applied = 0;
  if (process.env.TG_OLD_LAYER === "1") return null;
  try {
    const { text, layer } = telegramLayerSchema();
    if (!(layer > 198)) return null;
    const file = require.resolve("telegram/tl/apiTl.js");
    if (require.cache[file] && require.cache[file].exports !== text) {
      // הספרייה כבר נטענה עם הסכמה הישנה: לא מחליפים באמצע
      if (require.cache[require.resolve("telegram/tl/api.js")]) return null;
    }
    const mod = new Module(file);
    mod.filename = file;
    mod.loaded = true;
    mod.exports = text;
    require.cache[file] = mod;
    applied = layer;
    return layer;
  } catch (e) {
    console.log(`⚠️ [טלגרם] הסכמה החדשה לא נטענה, נשארים עם הישנה: ${e?.message}`);
    return null;
  }
}

/** אחרי import("telegram"): מספר השכבה שנשלח לטלגרם בחיבור */
export function setTelegramLayerNumber(layer) {
  if (!layer) return;
  const all = require("telegram/tl/AllTLObjects.js");
  all.LAYER = layer;
}

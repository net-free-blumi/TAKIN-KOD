// סוג רכב: זיהוי בנסיעות ופקודות הבוט
import assert from "node:assert/strict";
import { VEHICLES, parseVehicleCommand, readFilters, rejectReason } from "./driver-app-filters.js";
import { normalizeText } from "./matcher.js";

const types = (text) => Object.keys(VEHICLES).filter((k) => VEHICLES[k].test(normalizeText(text)));
assert.deepEqual(types("שמש ים מיניק 300"), ["van"]);
assert.deepEqual(types("צריך מניק לנתבג"), ["van"]);
assert.deepEqual(types("ב\"ב ירושלים 7 מק' 250"), ["van"]);
assert.deepEqual(types("12 מקומות לנתבג"), ["minibus"]);
assert.deepEqual(types("טרנזיט לטבריה"), ["minibus"]);
assert.deepEqual(types("8 מקומות שמש ים"), ["eight"]);
assert.deepEqual(types("שמש ים 12:00 180"), []);
assert.deepEqual(types("מיני מרקט רמה ב"), []);
assert.deepEqual(types("שמש פנימי 7"), []);

const cmd = (t) => parseVehicleCommand(normalizeText(t));
assert.deepEqual(cmd("רכב"), { show: true });
assert.deepEqual(cmd("רק רכב רגיל"), { hide: ["van", "eight", "minibus"], unhide: [] });
assert.deepEqual(cmd("בלי מיניק"), { hide: ["van"], unhide: [] });
assert.deepEqual(cmd("בלי מניק ו12"), { hide: ["van", "minibus"], unhide: [] });
assert.deepEqual(cmd("בלי 12 מק'"), { hide: ["minibus"], unhide: [] });
assert.deepEqual(cmd("בלי 7 מקומות ו12 מקומות"), { hide: ["van", "minibus"], unhide: [] });
assert.deepEqual(cmd("עם 8"), { hide: [], unhide: ["eight"] });
assert.deepEqual(cmd("כל הרכבים"), { hide: [], unhide: ["station", "van", "eight", "minibus"] });
// לא פקודות רכב: לא נבלעות
for (const t of ["בלי סיכום", "עם סיכום", "שמש ים", "בלי", "עם הסדרן", "רק בפרטי"]) assert.equal(cmd(t), null, t);

// סינון בפועל
if (typeof rejectReason === "function") {
  const f = readFilters({ hideVehicles: ["van", "minibus"] });
  const reason = (text) => rejectReason(f, { text, groupJid: "1@g.us", senderPhone: "", senderName: "" }, Date.now());
  assert.equal(reason("שמש ים מיניק 300"), "סוג רכב");
  assert.equal(reason("שמש ים 180"), null);
}
console.log("✅ test-vehicle-filter: הכל עבר");

import assert from "node:assert/strict";
import { getPeerIp } from "./dashboard-api.js";

const req = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });

// חיבור ישיר: הכותרת לא נחשבת, אחרת אפשר לזייף כתובת ולעקוף את הגבלת הניסיונות
assert.equal(getPeerIp(req("203.0.113.5")), "203.0.113.5");
assert.equal(getPeerIp(req("203.0.113.5", { "x-peer-ip": "198.51.100.9" })), "203.0.113.5");

// דרך Caddy באותו שרת: הכתובת שהוא ראה
for (const local of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
  assert.equal(getPeerIp(req(local, { "x-peer-ip": "198.51.100.9" })), "198.51.100.9");
  assert.equal(getPeerIp(req(local)), local);
}
assert.equal(getPeerIp({ headers: {} }), "unknown");

console.log("✅ כתובת המתחבר נכונה, גם מאחורי Caddy");
process.exit(0);

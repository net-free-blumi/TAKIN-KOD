// הגדרת מצב חכם בשרת: מקבל מ-stdin שתי שורות (טוקן המנוי, קוד PIN חדש) ומעדכן את .env.
// מריצים מהמחשב עם "מצב חכם - הגדרה.ps1", כך שהטוקן והקוד לא מופיעים בשום פקודה או צ'אט.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPin } from "./admin-ai.js";

const dir = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.join(dir, ".env");
const [token = "", pin = ""] = fs.readFileSync(0, "utf8").replace(/^﻿/, "").split(/\r?\n/).map((s) => s.trim());

if (token.length < 20 || /\s/.test(token)) {
  console.error("❌ הטוקן לא נראה תקין (צריך את הקוד הארוך ש-claude setup-token מדפיס)");
  process.exit(1);
}
if (pin.length < 6 || /\s/.test(pin)) {
  console.error("❌ הקוד חייב להיות לפחות 6 תווים, בלי רווחים");
  process.exit(1);
}

const old = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
fs.writeFileSync(`${envPath}.bak-smart-mode`, old, { mode: 0o600 });
const kept = old.split(/\r?\n/).filter((l) => !/^\s*(CLAUDE_CODE_OAUTH_TOKEN|ADMIN_AI_PIN_HASH|ADMIN_CLAUDE_SSH_KEY)\s*=/.test(l));
while (kept.length && kept[kept.length - 1] === "") kept.pop();
kept.push(`CLAUDE_CODE_OAUTH_TOKEN=${token}`, `ADMIN_AI_PIN_HASH=${hashPin(pin)}`);
const deployKey = path.join(process.env.HOME || "/home/ubuntu", ".ssh", "admin_ai_deploy");
if (fs.existsSync(deployKey)) kept.push(`ADMIN_CLAUDE_SSH_KEY=${deployKey}`);
fs.writeFileSync(envPath, kept.join("\n") + "\n", { mode: 0o600 });
fs.chmodSync(envPath, 0o600);
console.log("✅ נשמר. הבוט צריך הפעלה מחדש כדי לקרוא את ההגדרות (pm2 restart wa-bot).");

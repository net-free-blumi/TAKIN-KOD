#!/usr/bin/env node
// כלי ש-Claude מריץ במצב חכם כדי לעבוד מול ה-API של אתר הניהול (localhost).
//   node admin-api.mjs get /api/sessions                 קריאה, רץ מיד
//   node admin-api.mjs post /api/sessions/disconnect '{"phone":"9725..."}' "ניתוק הנהג X"
//      שינוי: לא רץ! נשמר כפעולה שמחכה לאישור המנהל (כפתור "אשר" + קוד), והבוט מבצע אותה אחרי האישור.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
export const ACTION_PATH = process.env.ADMIN_ACTION_PATH || path.join(os.homedir(), "admin-ai", "pending-action.json");
// פעולות שהורסות הרבה בבת אחת: לא דרך הוואטסאפ בכלל, רק מהאתר
export const BLOCKED_POSTS = ["/api/sessions/clear-all", "/api/bot/reset-auth", "/api/bot/stop", "/api/errors/client", "/api/login", "/api/auth"];

function readEnvValue(name) {
  if (process.env[name]) return process.env[name].trim();
  try {
    const m = fs.readFileSync(path.join(dir, ".env"), "utf8").match(new RegExp(`^${name}=(.*)$`, "m"));
    return m ? m[1].trim().replace(/^["']|["']$/g, "") : "";
  } catch {
    return "";
  }
}

function password() {
  const p = readEnvValue("DASHBOARD_PASSWORD");
  if (p) return p;
  try {
    return fs.readFileSync(path.join(dir, "dashboard.secret"), "utf8").trim();
  } catch {
    return "";
  }
}

export async function callApi(method, apiPath, body) {
  const port = Number(readEnvValue("DASHBOARD_PORT") || readEnvValue("PORT") || 3000);
  const base = `http://127.0.0.1:${port}`;
  const login = await fetch(`${base}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: password() }),
  }).then((r) => r.json());
  if (!login?.token) throw new Error("התחברות ל-API נכשלה: " + (login?.error || "אין טוקן"));
  const res = await fetch(base + apiPath, {
    method,
    headers: { "content-type": "application/json", authorization: `Bearer ${login.token}` },
    body: method === "GET" ? undefined : JSON.stringify(body || {}),
  });
  const text = await res.text();
  return { status: res.status, text };
}

async function main() {
  const [m = "", p = "", bodyRaw = "", ...summaryParts] = process.argv.slice(2);
  const method = m.toUpperCase();
  if (!["GET", "POST"].includes(method) || !p.startsWith("/api/")) {
    console.log("שימוש: get /api/... | post /api/... '<json>' \"תיאור קצר בעברית\"");
    process.exitCode = 2;
    return;
  }
  if (method === "GET") {
    const r = await callApi("GET", p);
    console.log(`HTTP ${r.status}\n${r.text.slice(0, 20000)}`);
    return;
  }
  if (BLOCKED_POSTS.some((b) => p.split("?")[0] === b)) {
    console.log(`❌ ${p} חסום מהוואטסאפ. אפשר רק מאתר הניהול.`);
    process.exitCode = 1;
    return;
  }
  let body = {};
  if (bodyRaw) {
    try {
      body = JSON.parse(bodyRaw);
    } catch {
      console.log("❌ ה-JSON לא תקין");
      process.exitCode = 1;
      return;
    }
  }
  const summary = summaryParts.join(" ").trim() || `${method} ${p}`;
  fs.mkdirSync(path.dirname(ACTION_PATH), { recursive: true });
  fs.writeFileSync(ACTION_PATH, JSON.stringify({ method, path: p, body, summary, at: Date.now() }, null, 1));
  console.log(`⏳ נשמר כפעולה שמחכה לאישור המנהל: ${summary}. לא בוצע עדיין. אל תכתוב שזה בוצע.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error("❌ " + e.message);
    process.exitCode = 1;
  });
}

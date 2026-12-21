// פרסום גרסה של האפליקציה באתר, בפקודה אחת (אחרי build.mjs):
//   node driver-app/release.mjs --version 1.8.0 --code 9
// מעתיק את ה-APK ל-public/nahagim.apk, ומעדכן את מספר הגרסה בדף ההורדה (app-version.json),
// במסך הכניסה של האתר, ובשם הקובץ שהטלפון שומר ("תפסתי בוט 1.8.0.apk", בכותרת שב-vercel.json).
// את "מה חדש" כותבים ביד ב-public/app-version.json.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const { values } = parseArgs({ options: { version: { type: "string" }, code: { type: "string" } } });
const version = values.version || "";
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("צריך --version, למשל 1.8.0");
const code = values.code || "";
if (!/^[1-9]\d*$/.test(code)) throw new Error("צריך --code, אותו מספר שנתת ל-build.mjs");

const apk = path.join(here, "build", `nahagim-${version}.apk`);
if (!existsSync(apk)) throw new Error(`לא נמצא ${apk}. קודם build.mjs עם אותה גרסה.`);
copyFileSync(apk, path.join(root, "public", "nahagim.apk"));

const versionFile = path.join(root, "public", "app-version.json");
const info = JSON.parse(readFileSync(versionFile, "utf8"));
info.version = version;
info.date = new Date().toISOString().slice(0, 10);
writeFileSync(versionFile, `${JSON.stringify(info, null, 2)}\n`);

// כל גרסה נשמרת גם בדף הגרסאות (/app/versions), כדי שתמיד אפשר יהיה להוריד אותה שוב
const archive = path.join(root, "public", "app", "versions");
copyFileSync(apk, path.join(archive, `nahagim-${version}.apk`));
const listFile = path.join(archive, "versions.json");
const list = JSON.parse(readFileSync(listFile, "utf8")).filter((v) => v.file !== `nahagim-${version}.apk`);
list.push({ version, code: Number(code), date: info.date, file: `nahagim-${version}.apk`, notes: info.notes || [] });
list.sort((a, b) => b.code - a.code);
writeFileSync(listFile, `${JSON.stringify(list, null, 2)}\n`);

const login = path.join(root, "src", "components", "LoginScreen.tsx");
writeFileSync(login, readFileSync(login, "utf8")
  .replace(/download="(?:נהגים|תפסתי בוט) \d+\.\d+\.\d+\.apk"/, `download="תפסתי בוט ${version}.apk"`)
  .replace(/לאנדרואיד \(\d+\.\d+\.\d+\)/, `לאנדרואיד (${version})`));

const vercelFile = path.join(root, "vercel.json");
const vercel = JSON.parse(readFileSync(vercelFile, "utf8"));
const header = vercel.headers?.find((h) => h.source === "/nahagim.apk")?.headers.find((h) => h.key === "Content-Disposition");
if (!header) throw new Error("חסרה הכותרת של /nahagim.apk ב-vercel.json");
header.value = `attachment; filename="nahagim-${version}.apk"; filename*=UTF-8''${encodeURIComponent(`תפסתי בוט ${version}.apk`)}`;
writeFileSync(vercelFile, `${JSON.stringify(vercel, null, 2)}\n`);

console.log(`✅ גרסה ${version}: public/nahagim.apk, app-version.json, LoginScreen.tsx, vercel.json`);

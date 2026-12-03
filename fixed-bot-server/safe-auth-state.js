// safe-auth-state.js - שמירת קובצי חיבור וואטסאפ בצורה שלא נשברת בהפעלה מחדש / קריסה
//
// הבעיה: useMultiFileAuthState של Baileys כותב ישירות לקובץ (writeFile = ריקון ואז כתיבה).
// אם התהליך נהרג באמצע (pm2 restart אחרי עדכון מגיטהאב, קריסה, SIGKILL) creds.json נשאר ריק
// או חצי כתוב. בעלייה הבאה Baileys לא מצליח לקרוא אותו, יוצר זהות חדשה - והחשבון "מתנתק".
//
// הפתרון:
// 1. כתיבה אטומית: כותבים לקובץ זמני, fsync, ואז rename. קובץ קיים אף פעם לא נשאר חצי כתוב.
// 2. גיבוי creds.json.bak של מצב מחובר ותקין, ושחזור אוטומטי ממנו אם הקובץ הראשי פגום.
// 3. flush(): מחכים שכל הכתיבות יסתיימו לפני יציאה מסודרת.

import { open, readFile, rename, unlink, mkdir, readdir, copyFile } from "node:fs/promises";
import { join, relative, isAbsolute } from "node:path";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { initAuthCreds, BufferJSON, proto } from "@whiskeysockets/baileys";

// תור כתיבה גלובלי לפי נתיב מלא: גם סוקט ישן וגם חדש על אותה תיקייה כותבים לפי הסדר
const queues = new Map();
const pendingAll = new Set(); // כל הכתיבות שעדיין רצות (בוט + נהגים) לצורך flush ביציאה

const fixFileName = (file) => file?.replace(/\//g, "__")?.replace(/:/g, "-");

// rename אטומי מגן מקריסה / הריגת תהליך. fsync (הגנה גם מנפילת חשמל) רק ל-creds.json:
// מפתחות נכתבים כמעט בכל הודעה (מאות קבוצות), ו-fsync לכל אחד מעמיס את הדיסק ומאט את כל השרת.
async function atomicWrite(filePath, text, durable = false) {
  const tmp = `${filePath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  const fh = await open(tmp, "w");
  try {
    await fh.writeFile(text, "utf8");
    if (durable) await fh.sync();
  } finally {
    await fh.close();
  }
  await rename(tmp, filePath);
}

function parseJson(text) {
  if (!text || !text.trim()) return null;
  return JSON.parse(text, BufferJSON.reviver);
}

const dirtyFlushers = new Set();

export async function useSafeMultiFileAuthState(folder) {
  await mkdir(folder, { recursive: true });

  // ניקוי קבצים זמניים שנשארו מכתיבה שנקטעה (הקובץ האמיתי שלם בזכות rename).
  // ברקע ולא בדרך לחיבור: בתיקייה עם מאות אלפי קבצים סריקה כזו יכולה לקחת דקות.
  readdir(folder)
    .then(async (files) => {
      for (const f of files) if (f.endsWith(".tmp")) await unlink(join(folder, f)).catch(() => {});
    })
    .catch(() => {});

  const pending = new Set();

  const enqueue = (name, job) => {
    const file = join(folder, name);
    const prev = queues.get(file) || Promise.resolve();
    const next = prev.then(job, job);
    const tracked = next.catch((err) => {
      console.error(`⚠️ שמירת ${file} נכשלה:`, err?.message || err);
    });
    queues.set(file, tracked);
    pending.add(tracked);
    pendingAll.add(tracked);
    tracked.finally(() => {
      pending.delete(tracked);
      pendingAll.delete(tracked);
      if (queues.get(file) === tracked) queues.delete(file);
    });
    return next;
  };

  const writeData = (data, file) => {
    const name = fixFileName(file);
    const text = JSON.stringify(data, BufferJSON.replacer);
    return enqueue(name, () => atomicWrite(join(folder, name), text, name === "creds.json"));
  };

  // מפתחות קבוצות (sender-key) משתנים בכל הודעת קבוצה, וקבצים שלהם מגיעים ל-450KB.
  // כתיבה של כל אחד מהם בכל הודעה העמיסה את המעבד (שרת של ליבה אחת). לכן: שומרים את הערך האחרון בזיכרון
  // וכותבים לדיסק פעם בשנייה (וגם בכיבוי מסודר). קריאה מחזירה תמיד את הערך האחרון מהזיכרון.
  // מפתח קבוצה ישן בשנייה אחת לא שובר פענוח: הוא מתקדם קדימה לבד להודעה הבאה.
  const dirtySenderKeys = new Map();
  let dirtyTimer = null;
  const flushDirty = () => {
    clearTimeout(dirtyTimer);
    dirtyTimer = null;
    const tasks = [];
    for (const [file, value] of dirtySenderKeys) tasks.push(writeData(value, file));
    dirtySenderKeys.clear();
    return Promise.all(tasks);
  };
  dirtyFlushers.add(flushDirty);

  const readData = async (file) => {
    if (dirtySenderKeys.has(file)) return dirtySenderKeys.get(file);
    const name = fixFileName(file);
    await queues.get(join(folder, name));
    try {
      return parseJson(await readFile(join(folder, name), "utf8"));
    } catch (e) {
      return null;
    }
  };

  const removeData = (file) => {
    const name = fixFileName(file);
    return enqueue(name, () => unlink(join(folder, name)).catch(() => {}));
  };

  // טעינת creds: קובץ ראשי, ואם הוא קיים אבל פגום - הגיבוי האחרון של מצב מחובר.
  // חשוב: תיקייה בלי creds.json בכלל = בקשה מכוונת לחיבור חדש (איפוס / ארכיון / צימוד ראשון).
  // במצב כזה אסור לשחזר כלום - אחרת משחזרים חשבון שנותק (401) ונכנסים ללולאה בלי QR.
  const credsExists = existsSync(join(folder, "creds.json"));
  let creds = await readData("creds.json");
  let restoredFromBackup = false;
  const credsCorrupt = credsExists && !creds;
  if (credsCorrupt) {
    try {
      creds = parseJson(await readFile(join(folder, "creds.json.bak"), "utf8"));
      if (creds) {
        restoredFromBackup = true;
        console.log(`🛟 creds.json ב-${folder} היה פגום/חסר - שוחזר מהגיבוי האחרון (creds.json.bak)`);
        await writeData(creds, "creds.json");
      }
    } catch (e) {}
  }
  // רשת ביטחון אחרונה: הגיבוי ש-auto-sync.sh שומר לפני כל עדכון (/tmp/wa-safe-bak/<זמן>/auth/...)
  if (credsCorrupt && !creds) {
    try {
      const rel = relative(process.cwd(), folder);
      if (rel && !rel.startsWith("..") && !isAbsolute(rel) && existsSync("/tmp/wa-safe-bak")) {
        const snaps = readdirSync("/tmp/wa-safe-bak").sort().reverse();
        for (const snap of snaps) {
          const candidate = join("/tmp/wa-safe-bak", snap, rel, "creds.json");
          if (!existsSync(candidate)) continue;
          const c = parseJson(readFileSync(candidate, "utf8"));
          if (c && (c.registered || c.me?.id)) {
            creds = c;
            restoredFromBackup = true;
            console.log(`🛟 creds.json ב-${folder} שוחזר מגיבוי העדכון ${candidate}`);
            await writeData(creds, "creds.json");
            break;
          }
        }
      }
    } catch (e) {}
  }
  if (!creds) creds = initAuthCreds();

  const flush = async () => {
    await flushDirty();
    while (pending.size) await Promise.allSettled([...pending]);
  };

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const data = {};
          await Promise.all(
            ids.map(async (id) => {
              let value = await readData(`${type}-${id}.json`);
              if (type === "app-state-sync-key" && value) {
                value = proto.Message.AppStateSyncKeyData.fromObject(value);
              }
              data[id] = value;
            })
          );
          return data;
        },
        set: async (data) => {
          const tasks = [];
          for (const category in data) {
            for (const id in data[category]) {
              const value = data[category][id];
              const file = `${category}-${id}.json`;
              if (category === "sender-key" && value) {
                dirtySenderKeys.set(file, value);
                if (!dirtyTimer) {
                  dirtyTimer = setTimeout(() => flushDirty().catch(() => {}), 1000);
                  dirtyTimer.unref?.();
                }
                continue;
              }
              dirtySenderKeys.delete(file);
              tasks.push(value ? writeData(value, file) : removeData(file));
            }
          }
          await Promise.all(tasks);
        },
      },
    },
    saveCreds: () => writeData(creds, "creds.json"),
    // נקרא כשהחיבור פתוח ותקין: שומר עותק ידוע-כטוב לשחזור
    backupCreds: () =>
      enqueue("creds.json", async () => {
        await copyFile(join(folder, "creds.json"), join(folder, "creds.json.bak.tmp"));
        await rename(join(folder, "creds.json.bak.tmp"), join(folder, "creds.json.bak"));
      }),
    flush,
    restoredFromBackup,
  };
}

// מחכה שכל הכתיבות של כל החשבונות יסתיימו (עם תקרת זמן)
export async function flushAllAuthStates(timeoutMs = 5000) {
  await Promise.allSettled([...dirtyFlushers].map((fn) => fn()));
  const deadline = Date.now() + timeoutMs;
  while (pendingAll.size && Date.now() < deadline) {
    await Promise.race([Promise.allSettled([...pendingAll]), new Promise((r) => setTimeout(r, deadline - Date.now()))]);
  }
}

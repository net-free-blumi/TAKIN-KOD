// בדיקת הודעת תפוצה עם קבצים: העלאה בחלקים, סוג ההודעה בוואטסאפ, וסדר השליחה לכל נהג
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createBroadcastMedia, kindOf, contentFor, planMessages, runBroadcast, MAX_FILE_BYTES } from "./broadcast-media.js";

let failed = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "✅" : "❌"} ${name}${!ok && extra ? ` | ${extra}` : ""}`);
  if (!ok) failed++;
};
const throws = (fn) => { try { fn(); return false; } catch { return true; } };

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bc-test-"));
const store = createBroadcastMedia({ dir });
const id = () => crypto.randomBytes(10).toString("hex");

// ---------- סוגים ----------
check("תמונה = image", kindOf("image/jpeg", "a.jpg") === "image" && kindOf("", "b.PNG") === "image");
check("סרטון = video (גם mov)", kindOf("video/mp4", "a.mp4") === "video" && kindOf("", "c.mov") === "video");
check("קול = audio", kindOf("audio/mpeg", "a.mp3") === "audio");
check("PDF = document", kindOf("application/pdf", "a.pdf") === "document");
check("סרטון נשלח כסרטון ולא כקובץ", "video" in contentFor({ kind: "video", mime: "video/mp4" }, Buffer.from("x"), "שלום") && !("document" in contentFor({ kind: "video", mime: "video/mp4" }, Buffer.from("x"))));
check("תמונה עם כיתוב", contentFor({ kind: "image", mime: "image/jpeg" }, Buffer.from("x"), "כיתוב").caption === "כיתוב");
check("webm יוצא כקובץ (לא מתנגן בוואטסאפ)", kindOf("video/webm", "a.webm") === "document");
check("MOV מאייפון נשלח כ-MP4", contentFor({ kind: "video", mime: "video/quicktime" }, Buffer.from("x")).mimetype === "video/mp4");
check("תמונה קטנה מהאתר מצורפת לתצוגה", contentFor({ kind: "video", mime: "video/mp4" }, Buffer.from("x"), "", Buffer.from("t")).jpegThumbnail.toString() === "t");
check("מסמך עם שם קובץ", contentFor({ kind: "document", mime: "application/pdf", name: "דף.pdf" }, Buffer.from("x")).fileName === "דף.pdf");

// ---------- העלאה בחלקים ----------
const data = crypto.randomBytes(5 * 1024 * 1024 + 123);
const up = id();
const parts = [data.subarray(0, 2 * 1024 * 1024), data.subarray(2 * 1024 * 1024, 4 * 1024 * 1024), data.subarray(4 * 1024 * 1024)];
const meta = { id: up, total: 3, name: "סרטון חתונה.mp4", mime: "video/mp4", size: data.length };
let r = store.saveChunk({ ...meta, index: 2 }, parts[2]);
check("חלק לא לפי הסדר נקלט", r.done === false);
r = store.saveChunk({ ...meta, index: 0 }, parts[0]);
r = store.saveChunk({ ...meta, index: 1 }, parts[1]);
check("כל החלקים הגיעו: קובץ מוכן", r.done && r.media.kind === "video" && r.media.size === data.length);
const got = store.get(up);
check("הקובץ שנבנה זהה למקור", got && fs.readFileSync(got.path).equals(data));
check("חלק כפול אחרי הסיום לא שובר", store.saveChunk({ ...meta, index: 1 }, parts[1]).done === true);
check("מזהה לא תקין נדחה", throws(() => store.saveChunk({ ...meta, id: "../../etc", index: 0 }, parts[0])));
check("קובץ גדול מדי נדחה", throws(() => store.saveChunk({ ...meta, id: id(), size: MAX_FILE_BYTES + 1, index: 0 }, parts[0])));
check("חלק גדול מ-4MB נדחה", throws(() => store.saveChunk({ ...meta, id: id(), index: 0 }, Buffer.alloc(4 * 1024 * 1024 + 1))));
const bad = id();
store.saveChunk({ id: bad, total: 2, name: "a.jpg", mime: "image/jpeg", size: 10, index: 0 }, Buffer.alloc(4));
check("גודל שלא מתאים להצהרה נדחה", throws(() => store.saveChunk({ id: bad, total: 2, name: "a.jpg", mime: "image/jpeg", size: 10, index: 1 }, Buffer.alloc(4))));
check("שם קובץ מנוקה", store.saveChunk({ id: id(), total: 1, name: "../x/y.jpg", mime: "image/jpeg", size: 3, index: 0 }, Buffer.alloc(3)).media.name === ".._x_y.jpg");

// ---------- סדר ההודעות ----------
const img = { id: "i", kind: "image" }, vid = { id: "v", kind: "video" }, aud = { id: "a", kind: "audio" };
let plan = planMessages("שלום", [vid, img]);
check("טקסט + סרטון: הטקסט ככיתוב של הסרטון, בלי הודעה נפרדת", plan.length === 2 && plan[0].media === vid && plan[0].caption === "שלום" && !plan[1].caption);
plan = planMessages("שלום", [aud]);
check("טקסט + קול: הטקסט נשלח קודם", plan.length === 2 && plan[0].text === "שלום" && plan[1].media === aud);
plan = planMessages("", [img]);
check("רק תמונה, בלי טקסט", plan.length === 1 && plan[0].media === img && !plan[0].caption);
check("רק טקסט", planMessages("היי", []).length === 1);

// ---------- שליחה ----------
const sent = [];
const sock = { sendMessage: async (jid, content) => { if (jid.startsWith("bad")) throw new Error("נכשל"); sent.push({ jid, content }); } };
const progress = [];
const res = await runBroadcast({
  sock,
  targets: [{ phone: "972500000001", name: "א" }, { phone: "bad", name: "ב" }, { phone: "972500000003", name: "ג" }],
  message: "הודעה חשובה",
  media: [{ ...got }],
  jidOf: (p) => `${p}@s.whatsapp.net`,
  delayMs: 0,
  onProgress: (p) => progress.push(p.sentCount + p.failedCount),
});
check("נשלח לשניים, אחד נכשל", res.sentCount === 2 && res.failedCount === 1 && res.total === 3);
check("כל נהג קיבל סרטון אחד עם הכיתוב", sent.length === 2 && sent.every((m) => Buffer.isBuffer(m.content.video) && m.content.caption === "הודעה חשובה" && m.content.mimetype === "video/mp4"));
check("התקדמות מדווחת אחרי כל נהג", progress.join() === "1,2,3");

fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n❌ ${failed} בדיקות נכשלו` : "\n✅ כל הבדיקות עברו");
process.exit(failed ? 1 : 0);

// אישור קבלה לסטטוסים של אנשי קשר, כדי שוואטסאפ לא ינתק את כל החיבורים כל 50 דקות.
//
// וואטסאפ שולח סטטוסים כפריט חדש מסוג <status> (במקום הודעה מ-status@broadcast). ב-Baileys rc14 אין לזה טיפול,
// ולכן אף אחד לא מאשר שהפריט התקבל. אחרי כ-50 דקות בלי אישור וואטסאפ סוגר את החיבור
// (קוד 500, "Stream Errored (ack)" עם class="status"), ואחרי החיבור מחדש שולח שוב את אותם סטטוסים. חוזר חלילה.
// נמדד 30-31.12: בכל 341 הניתוקים עם פירוט זו הייתה הסיבה, ומצבור של עד 1,934 סטטוסים לחשבון שלא מתרוקן.
// באג ידוע: https://github.com/WhiskeySockets/Baileys/issues/2858 (תוקן ב-7.3, הגרסה שלנו לקישור).
//
// מאשרים בלי לפענח (הבוט לא משתמש בסטטוסים של אחרים). בלי קוד שגיאה: אישור עם שגיאה משאיר את הפריט בתור.
// אין כאן "נצפה": זה אישור מסירה של המכשיר, והמפרסם לא רואה צפייה.
export function ackStatusStanzas(sock, { log = console.log, now = Date.now } = {}) {
  const ws = sock?.ws;
  if (!ws?.on || typeof sock.sendMessageAck !== "function") return;
  let acked = 0;
  let loggedAt = 0;
  ws.on("CB:status", async (node) => {
    if (!node?.attrs?.id || !node.attrs.from) return;
    try {
      await sock.sendMessageAck(node);
      acked++;
      if (now() - loggedAt < 10 * 60 * 1000) return;
      loggedAt = now();
      log(`👁️ [סטטוסים ...${String(sock.user?.id || "").split(/[:@]/)[0].slice(-3)}] אושרו לוואטסאפ ${acked} סטטוסים בחיבור הזה`);
    } catch (e) {} // החיבור נסגר באמצע: וואטסאפ ישלח שוב אחרי החיבור הבא
  });
}

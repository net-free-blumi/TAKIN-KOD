#!/bin/bash
# rollback-watch.sh - רץ בנפרד מ-auto-sync.sh (תהליך עצמאי, כדי ש-pm2 restart לא יהרוג אותו).
# 75 שניות אחרי עדכון בודק שהבוט לא קורס. אם הוא קורס שוב ושוב: חוזר לגרסה הקודמת שעבדה,
# מסמן את העדכון כפגום (auto-sync מדלג עליו עד קומיט חדש), והבוט מדווח לקבוצת התיקונים.
# שימוש: rollback-watch.sh <תיקיית השרת> <BEFORE> <AFTER> <מספר הפעלות לפני> <md5 של package-lock> <שם ב-pm2>
set -u
DIR="$1"; BEFORE="$2"; AFTER="$3"; R0="$4"; LOCK_AFTER="$5"; PM2_NAME="${6:-wa-bot}"
DATA_ITEMS="admin-ai-state.json auth users.json users.backup.json searches.json lid-map.json group-metadata.json onboarding-alerts.json dashboard.secret telegram_sessions telegram-bot-links.json ui-settings.json driver-app-data .env"
cd "$DIR" || exit 1

pm2_state() {
  pm2 jlist 2>/dev/null | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const p=JSON.parse(d).find(x=>x.name===process.argv[1]);console.log(p?p.pm2_env.restart_time+" "+p.pm2_env.status:"0 missing")}catch(e){console.log("0 unknown")}})' "$PM2_NAME"
}

sleep 75
STATE="$(pm2_state)"
R1="$(echo "$STATE" | cut -d' ' -f1)"
ST="$(echo "$STATE" | cut -d' ' -f2)"
# הפעלה מחדש אחת היא של העדכון עצמו; עוד 2 ומעלה תוך 75 שניות = קריסה בלולאה
CRASHES=$((R1 - R0 - 1))
if [ "$ST" = "online" ] && [ "$CRASHES" -lt 2 ]; then
  echo "[$(date '+%F %T')] ✅ בדיקה אחרי העדכון: הבוט יציב ($AFTER)"
  exit 0
fi

echo "[$(date '+%F %T')] 🚨 הבוט קורס אחרי העדכון ($ST, קריסות: $CRASHES). חוזר לגרסה הקודמת $BEFORE"
echo "$AFTER" > /tmp/wa-bad-commit
CRASH_LOG="$(pm2 logs "$PM2_NAME" --err --lines 25 --nostream 2>/dev/null | tail -n 25 | cut -c1-300)"
git reset -q --hard "$BEFORE" || { echo "❌ git reset נכשל"; exit 1; }
if [ -d fixed-bot-server ]; then
  for item in fixed-bot-server/* fixed-bot-server/.[!.]*; do
    [ -e "$item" ] || continue
    name="$(basename "$item")"
    case " $DATA_ITEMS node_modules " in *" $name "*) continue ;; esac
    cp -rf "$item" ./
  done
fi
LOCK_NOW="$(md5sum < fixed-bot-server/package-lock.json 2>/dev/null)"
[ "$LOCK_NOW" != "$LOCK_AFTER" ] && npm install --omit=dev --no-audit --no-fund
node -e 'require("fs").writeFileSync("/tmp/wa-rollback.json",JSON.stringify({at:Date.now(),bad:process.argv[1],good:process.argv[2],status:process.argv[3],log:process.argv[4]}))' "$AFTER" "$BEFORE" "$ST" "$CRASH_LOG"
pm2 restart "$PM2_NAME" --update-env --kill-timeout 8000 || pm2 restart "$PM2_NAME" --update-env
echo "[$(date '+%F %T')] ↩️ חזרה לגרסה $BEFORE הושלמה"

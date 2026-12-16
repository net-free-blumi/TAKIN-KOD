# הגדרת מצב חכם: קוד חיבור למנוי Claude + קוד אישור חדש. שום דבר מזה לא נשמר במחשב ולא נשלח לצ'אט.
$ErrorActionPreference = 'Stop'
$key = 'C:\Users\natan\Downloads\ssh-key-2026-10-18.key'
$server = 'ubuntu@82.70.210.206'
function Get-Plain($s) { [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)) }

$exe = Get-ChildItem "$env:LOCALAPPDATA\Claude-Data" -Filter claude.exe -Recurse -ErrorAction SilentlyContinue |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $exe) { Write-Host 'לא נמצא Claude Code במחשב'; exit 1 }

Write-Host ''
Write-Host 'שלב 1: ייפתח דפדפן. תתחבר לחשבון Claude שלך. בסוף יודפס כאן קוד ארוך שמתחיל ב-sk-ant-oat. תעתיק אותו.'
& $exe.FullName setup-token

Write-Host ''
$token = Get-Plain (Read-Host 'שלב 2: הדבק כאן את הקוד הארוך (לא יוצג על המסך)' -AsSecureString)
$pin1 = Get-Plain (Read-Host 'שלב 3: בחר קוד אישור חדש, לפחות 6 ספרות. תזכור אותו!' -AsSecureString)
$pin2 = Get-Plain (Read-Host 'שוב את אותו קוד' -AsSecureString)
if ($pin1 -ne $pin2) { Write-Host 'הקודים לא זהים. תריץ שוב.'; exit 1 }

Write-Host 'שומר בשרת ומפעיל מחדש את הבוט...'
"$token`n$pin1`n" | ssh -i $key $server 'cd ~/wa-rides-bot && node admin-claude-setup.mjs && pm2 restart wa-bot --update-env > /dev/null && echo DONE'
Write-Host ''
Write-Host 'עכשיו שלח לבוט בוואטסאפ: מצב חכם'

// "לא לבקש באישי" בכל הניסוחים: תגובה רק בקבוצה. "לבקש באישי" / "לבקש בפרטי" - לא נחשב
import { noPrivateRequest } from "./matcher.js";
const yes = ["8.30 מחר\nשמש שדה. אביי\n220 ₪\n*אין באישי*", "לא לבקש באישי!!", "באישי לא", "בקבוצה בלבד", "תגובות בקבוצה", "לא בפרטי!!", "רק בקבוצה", "אין פרטי", "לא לשלוח לפרטי"];
const no = ["לבקש באישי", "לבקש בפרטי 0541234567", "פנימי שמש 50\nרמה ד", "ללא פון", "שמש ים 150\nבפרטי לאחר אישור", "באישי לאילת"];
let bad = 0;
for (const s of yes) if (!noPrivateRequest(s)) { bad++; console.log("❌ צריך לזהות:", s); }
for (const s of no) if (noPrivateRequest(s)) { bad++; console.log("❌ לא צריך לזהות:", s); }
if (!noPrivateRequest("שמש ים 100", "לא לבקש באישי🙏")) { bad++; console.log("❌ שם הסדרן לא זוהה"); }
console.log(bad ? `❌ ${bad} נכשלו` : "✅ כל ניסוחי 'לא באישי' זוהו נכון");
process.exit(bad ? 1 : 0);

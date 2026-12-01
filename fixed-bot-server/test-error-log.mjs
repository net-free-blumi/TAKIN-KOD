// יומן הבאגים באתר: שגיאה שחוזרת מתאחדת עם מונה, ולכל שגיאה נשמר הקשר מלא (גרסה, שרת, מה קרה לפני, הסבר)
import { recordError, recordEvent, getErrorReports } from "./dashboard-api.js";

let bad = 0;
const check = (cond, label) => { if (!cond) { bad++; console.log("❌", label); } else console.log("✅", label); };

const list = getErrorReports();
list.length = 0;

recordEvent("system", "אירוע לפני השגיאה לבדיקה");
recordError("ride_delivery_failed", new Error("שליחה לנהג 972500000001 נכשלה"), { driverPhone: "972500000001" });
recordError("ride_delivery_failed", new Error("שליחה לנהג 972500000002 נכשלה"), { driverPhone: "972500000002" });
recordError("uncaught_exception", new Error("boom"));

check(list.length === 2, "שתי שגיאות זהות (מלבד המספר) מתאחדות לשורה אחת");
const delivery = list.find((e) => e.category === "ride_delivery_failed");
check(delivery?.count === 2, "המונה מראה שהשגיאה חזרה פעמיים");
check(delivery?.details?.driverPhone === "972500000002", "הפרטים מתעדכנים להופעה האחרונה");
check(Boolean(delivery?.hint), "יש הסבר מה זה אומר ומה לבדוק");
check(Boolean(delivery?.context?.code) && Boolean(delivery?.context?.server), "נשמר מצב המערכת: גרסת קוד ושרת");
check(delivery?.trail?.some((l) => l.includes("אירוע לפני השגיאה")), "נשמר מה קרה בבוט רגע לפני");
check(list[0].category === "uncaught_exception", "השגיאה האחרונה בראש הרשימה");
recordError("ride_delivery_failed", new Error("שליחה לנהג 972500000003 נכשלה"));
check(list[0].category === "ride_delivery_failed" && list[0].count === 3, "שגיאה שחוזרת קופצת לראש הרשימה");

list.length = 0;
console.log(bad ? `❌ ${bad} בדיקות נכשלו` : "✅ כל בדיקות יומן הבאגים עברו");
process.exit(bad ? 1 : 0);

// bot-ui-catalog.js - כל מסכי הבוט עם נתוני דוגמה, להדמיה ולעריכה באתר הניהול.
// ערכים משתנים מסומנים ⟪...⟫: שורה שמכילה אותם תלויה בנהג ולא נערכת כשורה שלמה.
import * as ui from "./bot-ui.js";
import { applyBotTexts } from "./bot-texts.js";

const V = (s) => `⟪${s}⟫`;
const search = {
  active: true,
  displayText: V("פנוי שמש"),
  searches: [{ displayText: V("פנוי שמש"), mode: "city_all", origin: "בית שמש" }],
};
const noSearch = { active: false, searches: [] };
const telegram = { connected: true, username: V("username") };
const botLink = { enabled: true, linked: false, username: "Nsiot_bot", link: "https://t.me/Nsiot_bot" };

// [מזהה, קבוצה, שם, יוצר הכרטיס]
const SCREENS = [
  ["awaitingApproval", "הצטרפות וחיבור", "1. בקשת הצטרפות נשלחה", () => ui.awaitingApprovalCard({ name: V("שם") })],
  ["requestPending", "הצטרפות וחיבור", "2. הבקשה עדיין ממתינה", () => ui.requestPendingCard()],
  ["adminJoinRequest", "הצטרפות וחיבור", "למנהל: בקשת הצטרפות", () => ui.adminJoinRequestCard({ name: V("שם"), phone: V("0521234567") })],
  ["approved", "הצטרפות וחיבור", "3. אושרת", () => ui.approvedCard({ name: V("שם") })],
  ["needPhone", "הצטרפות וחיבור", "חסר מספר טלפון", () => ui.needPhoneCard()],
  ["pairingCode", "הצטרפות וחיבור", "4. קוד החיבור", () => ui.pairingCodeCard(V("1234-5678"))],
  ["pairingExpired", "הצטרפות וחיבור", "הקוד פג", () => ui.pairingExpiredCard()],
  ["pairingWait", "הצטרפות וחיבור", "המתנה לקוד חדש", () => ui.pairingWaitCard(V("30"))],
  ["pairingFailed", "הצטרפות וחיבור", "הפקת הקוד נכשלה", () => ui.pairingFailedCard(V("סיבה"))],
  ["connectHelp", "הצטרפות וחיבור", "עזרה בחיבור", () => ui.connectHelpCard({ linkState: "unlinked" })],
  ["welcome", "הצטרפות וחיבור", "5. חובר בהצלחה", () => ui.welcomeCard()],
  ["reconnected", "הצטרפות וחיבור", "חובר מחדש", () => ui.reconnectedCard()],
  ["alreadyLinked", "הצטרפות וחיבור", "כבר מחובר", () => ui.alreadyLinkedCard("connected")],
  ["loggedOut", "הצטרפות וחיבור", "הוסר מהטלפון", () => ui.loggedOutCard()],

  ["menu", "תפריט ועזרה", "התפריט הראשי (מחפש)", () => ui.menuCard({ linkState: "connected", search })],
  ["menuIdle", "תפריט ועזרה", "התפריט הראשי (תפוס)", () => ui.menuCard({ linkState: "connected", search: noSearch })],
  ["menuUnlinked", "תפריט ועזרה", "התפריט (לא מחובר)", () => ui.menuCard({ linkState: "unlinked", search: noSearch })],
  ["guide", "תפריט ועזרה", "המדריך", () => ui.guideCard()],
  ["app", "תפריט ועזרה", "הורדת האפליקציה", () => ui.appCard({ app: { version: V("1.9.3") } })],
  ["appLoginCode", "תפריט ועזרה", "קוד כניסה לאפליקציה", () => ui.appLoginCodeCard(V("123456"))],
  ["connections", "תפריט ועזרה", "החיבורים שלי", () => ui.connectionsCard({ linkState: "connected", telegram, botLink })],
  ["disconnect", "תפריט ועזרה", "ניתוק", () => ui.disconnectCard({ linkState: "connected", telegram })],
  ["notUnderstood", "תפריט ועזרה", "לא הבנתי", () => ui.notUnderstoodCard({ search })],

  ["howSearch", "חיפוש", "איך מחפשים", () => ui.howSearchCard()],
  ["searches", "חיפוש", "החיפושים שלי", () => ui.searchesCard({ search })],
  ["searchesEmpty", "חיפוש", "אין חיפוש פעיל", () => ui.searchesCard({ search: noSearch })],
  ["searchStarted", "חיפוש", "חיפוש הופעל", () => ui.searchStartedCard({ search })],
  ["searchStopped", "חיפוש", "החיפוש נעצר", () => ui.searchStoppedCard()],
  ["confirmStop", "חיפוש", "אישור עצירה", () => ui.confirmStopCard({ search })],
  ["searchExists", "חיפוש", "החיפוש כבר קיים", () => ui.searchExistsCard({ search })],
  ["nightlyStop", "חיפוש", "עצירה לילית", () => ui.nightlyStopCard(V("פנוי שמש"))],

  ["howClaim", "תפיסת נסיעה", "איך תופסים", () => ui.howClaimCard()],
  ["claimSent", "תפיסת נסיעה", "הבקשה נשלחה", () => ui.claimSentCard(`✋ *בקשת הנסיעה נשלחה. בהצלחה!*\n\n${V("פרטי השליחה")}`, "ID")],
  ["rideGot", "תפיסת נסיעה", "קיבלתי", () => ui.rideGotCard()],
  ["rideGotFee", "תפיסת נסיעה", "קיבלתי: כמה תותים להוריד", () => ui.rideGotCard({ alertId: "ID", price: 150, defaultPct: 12 })],
  ["rideFeeOther", "תפיסת נסיעה", "עמלה: סכום או אחוז אחר", () => ui.rideFeeOtherCard()],
  ["rideFeeSaved", "תפיסת נסיעה", "עמלה נשמרה", () => ui.rideFeeSavedCard({ label: "12% (18 ₪)", price: 150, amount: 18, fee: { pct: 12 } })],
  ["feeDefaultSet", "תפיסת נסיעה", "עמלה קבועה", () => ui.feeDefaultSetCard(12)],
  ["monthMoney", "תפיסת נסיעה", "ההכנסות החודש", () => ui.monthMoneyCard({ today: { count: 1, income: 150, fee: 18, net: 132 }, month: { count: 20, income: 3000, fee: 360, net: 2640 } })],
  ["dispatcherApproved", "תפיסת נסיעה", "הסדרן אישר לך", () => ui.dispatcherApprovedCard({ route: V("ריש לקיש, לרמה ב"), dispatcher: V("סדרן"), contact: V("972521234567"), by: "phone" })],
  ["rideMissedAsk", "תפיסת נסיעה", "לא קיבלתי: למחוק?", () => ui.rideMissedAskCard("ID")],
  ["rideRemoved", "תפיסת נסיעה", "נמחקה מהרשימה", () => ui.rideRemovedCard()],
  ["rideKept", "תפיסת נסיעה", "נשארת ברשימה", () => ui.rideKeptCard()],

  ["telegram", "טלגרם", "טלגרם", () => ui.telegramCard({ telegram: { connected: false }, botLink })],
  ["telegramBot", "טלגרם", "בוט הטלגרם", () => ui.telegramBotCard({ botLink })],
  ["telegramCodeSent", "טלגרם", "קוד טלגרם נשלח", () => ui.telegramCodeSentCard()],
  ["telegramConnected", "טלגרם", "טלגרם חובר", () => ui.telegramConnectedCard(V("username"), botLink)],

  ["howPublish", "הפצת נסיעה", "איך מפיצים", () => ui.howPublishCard()],
  ["publishCancelled", "הפצת נסיעה", "ההפצה בוטלה", () => ui.publishCancelledCard()],
  ["publishArchived", "הפצת נסיעה", "הועבר לארכיון", () => ui.publishArchivedCard()],
];

// כל המסכים, כפי שהם במקור וכפי שהנהג יראה אותם אחרי העריכות
export function botScreens() {
  const out = [];
  for (const [id, group, title, make] of SCREENS) {
    try {
      const original = make();
      out.push({ id, group, title, original, edited: applyBotTexts(original) });
    } catch (err) {
      out.push({ id, group, title, error: err.message });
    }
  }
  return out;
}

// libsignal מדפיס לקונסול אובייקטי הצפנה ענקיים וסטאק מלא בכל Bad MAC / החלפת סשן.
// עשרות פעמים בדקה זה עומס מעבד מיותר. כאן מקצרים לשורה אחת (ללא מפתחות).
const origWarn = console.warn.bind(console);
const origError = console.error.bind(console);
const origInfo = console.info.bind(console);
let counts = { mac: 0, closing: 0, replace: 0 };
setInterval(() => {
  if (counts.mac || counts.closing || counts.replace) {
    origWarn(`[הצפנה] בדקה האחרונה: Bad MAC ${counts.mac}, סגירת סשן ${counts.closing}, החלפת סשן ${counts.replace}`);
    counts = { mac: 0, closing: 0, replace: 0 };
  }
}, 60000).unref();

console.info = (...a) => {
  if (a[0] === "Closing session:") { counts.closing++; return; }
  origInfo(...a);
};
console.warn = (...a) => {
  if (typeof a[0] === "string" && a[0].startsWith("Closing open session in favor")) { counts.replace++; return; }
  origWarn(...a);
};
console.error = (...a) => {
  if (typeof a[0] === "string" && a[0].startsWith("Session error:")) { counts.mac++; return; }
  origError(...a);
};

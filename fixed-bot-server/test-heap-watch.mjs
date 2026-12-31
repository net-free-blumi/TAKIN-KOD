import path from "node:path";
import { startHeapWatch } from "./heap-watch.js";

const lines = [];
startHeapWatch({ reportAtMin: [1, 2], unitMs: 300, log: (t) => lines.push(t) });
const held = [];
function leakyHolder() { for (let i = 0; i < 400000; i++) held.push({ a: i, b: `secret-${i}`, c: [i] }); }
function garbageMaker() { let x; for (let i = 0; i < 3e6; i++) x = { i, s: [i] }; return x; }
leakyHolder(); garbageMaker();
await new Promise((r) => setTimeout(r, 1500));
const text = lines.join("\n");
const ok = [
  ["שני דוחות", lines.filter((l) => l.includes("דקות מההפעלה")).length === 2],
  ["מזהה את מי שמחזיק זיכרון", /leakyHolder@test-heap-watch\.mjs/.test(lines.find((l) => l.startsWith("🧠  ")) || "")],
  ["זיכרון שפונה לא מופיע ככבד", !lines.some((l) => /garbageMaker/.test(l) && Number(l.match(/(\d+)MB/)[1]) > 5)],
  ["אין תוכן או נתיב מלא", !text.includes("secret-") && !text.includes(path.resolve("."))],
];
for (const [name, good] of ok) console.log(`${good ? "✅" : "❌"} ${name}`);
process.exit(held.length && ok.every(([, g]) => g) ? 0 : 1);

// מטמון מפתחות ההצפנה: אותה התנהגות כמו NodeCache, בלי חישוב הגודל שאכל את המעבד.
//   node test-key-cache.mjs
import assert from "node:assert/strict";
import NodeCache from "@cacheable/node-cache";
import { makeCacheableSignalKeyStore } from "@whiskeysockets/baileys";
import { createKeyCache } from "./key-cache.js";

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("get / set / del / flushAll ותפוגה אחרי שעה", () => {
  let t = 1000;
  const cache = createKeyCache({ ttlMs: 60 * 60 * 1000, now: () => t });
  const value = { a: 1 };
  cache.set("sender-key-1", value);
  assert.equal(cache.get("sender-key-1"), value, "אותו אובייקט, בלי העתקה");
  t += 59 * 60 * 1000;
  assert.equal(cache.get("sender-key-1"), value);
  t += 2 * 60 * 1000;
  assert.equal(cache.get("sender-key-1"), undefined, "פג אחרי שעה מהכתיבה");
  cache.set("a", 1);
  cache.set("b", 2);
  assert.equal(cache.del(["a", "zzz"]), 1);
  assert.equal(cache.get("a"), undefined);
  cache.flushAll();
  assert.equal(cache.get("b"), undefined);
});

test("ישנים נמחקים מהזיכרון גם בלי שקוראים אותם (בלי טיימר)", () => {
  let t = 0;
  const cache = createKeyCache({ ttlMs: 1000, sweepMs: 5000, now: () => t });
  for (let i = 0; i < 100; i++) cache.set(`old-${i}`, i);
  t = 6000;
  cache.set("new", 1);
  assert.equal(cache.size, 1);
});

test("עובד עם makeCacheableSignalKeyStore של Baileys: קריאה מהדיסק פעם אחת, כתיבה נשמרת", async () => {
  const disk = { "sender-key": { g1: { big: true } } };
  let reads = 0;
  const store = {
    async get(type, ids) {
      reads++;
      return Object.fromEntries(ids.map((id) => [id, disk[type]?.[id]]).filter(([, v]) => v));
    },
    async set(data) {
      for (const type in data) for (const id in data[type]) (disk[type] ||= {})[id] = data[type][id];
    },
  };
  const keys = makeCacheableSignalKeyStore(store, undefined, createKeyCache());
  assert.deepEqual(await keys.get("sender-key", ["g1"]), { g1: { big: true } });
  assert.deepEqual(await keys.get("sender-key", ["g1"]), { g1: { big: true } });
  assert.equal(reads, 1, "הפעם השנייה מהזיכרון");
  await keys.set({ "sender-key": { g2: { v: 2 } } });
  assert.deepEqual(await keys.get("sender-key", ["g2"]), { g2: { v: 2 } });
  assert.equal(reads, 1);
  assert.deepEqual(disk["sender-key"].g2, { v: 2 }, "נכתב גם לדיסק");
});

test("מהיר בהרבה מ-NodeCache על מפתח קבוצה גדול", () => {
  // בערך כמו sender-key של קבוצה פעילה: הרבה מפתחות הודעה, כל אחד עם Buffer
  const big = { senderKeyStates: Array.from({ length: 5 }, (_, s) => ({
    senderKeyId: s,
    senderChainKey: { iteration: 1, seed: Buffer.alloc(32, 1) },
    senderSigningKey: { public: Buffer.alloc(33, 2) },
    senderMessageKeys: Array.from({ length: 400 }, (_, i) => ({ iteration: i, seed: Buffer.alloc(32, 3) })),
  })) };
  const time = (cache) => {
    const start = process.hrtime.bigint();
    for (let i = 0; i < 5; i++) cache.set(`k${i}`, big);
    return Number(process.hrtime.bigint() - start) / 1e6;
  };
  const old = new NodeCache({ stdTTL: 3600, useClones: false });
  const oldMs = time(old);
  old.close?.();
  const newMs = time(createKeyCache());
  console.log(`   NodeCache: ${oldMs.toFixed(0)}ms, החדש: ${newMs.toFixed(2)}ms ל-5 כתיבות`);
  assert.ok(newMs * 50 < oldMs, `${newMs} מול ${oldMs}`);
});

for (const [name, fn] of tests) {
  try {
    await fn();
    passed++;
    console.log(`✅ ${name}`);
  } catch (err) {
    console.error(`❌ ${name}\n${err.stack}`);
    process.exitCode = 1;
  }
}
console.log(`\n${passed}/${tests.length} עברו`);
process.exit();

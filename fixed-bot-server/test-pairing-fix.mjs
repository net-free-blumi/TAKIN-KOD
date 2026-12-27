// צימוד: קוד עם nonce תקין והמתנה לתשובה, וברקוד שמתחדש כשוואטסאפ מבקש (סוקט Baileys אמיתי, בלי רשת)
import assert from "node:assert/strict";
import makeWASocket, { initAuthCreds } from "@whiskeysockets/baileys";
import pino from "pino";
import net from "node:net";
import { requestLinkCode, currentQr, handleRegRefresh } from "./pairing-fix.js";

// שרת שמקבל חיבור ולא עונה, כדי שהסוקט יישאר פתוח בלי לצאת לרשת
const silent = net.createServer(() => {});
await new Promise((r) => silent.listen(0, "127.0.0.1", r));

const open = () => {
  const creds = initAuthCreds();
  const sock = makeWASocket({
    auth: { creds, keys: { get: async () => ({}), set: async () => {} } },
    logger: pino({ level: "silent" }),
    waWebSocketUrl: `ws://127.0.0.1:${silent.address().port}`,
  });
  return { creds, sock };
};
const find = (n, tag) => n.content[0].content.find((c) => c.tag === tag);
const refresh = { tag: "notification", attrs: {}, content: [{ tag: "companion_reg_refresh", attrs: {} }] };

{
  const { creds, sock } = open();
  let sent;
  sock.query = async (n) => { sent = n; return { tag: "iq", attrs: {} }; };
  const code = await requestLinkCode(sock, "972500000001");
  assert.match(code, /^[1-9A-HJ-NP-TV-Z]{8}$/);
  assert.equal(creds.pairingCode, code);
  assert.equal(creds.me.id, "972500000001@s.whatsapp.net");
  assert.deepEqual([...find(sent, "link_code_pairing_nonce").content], [0]);
  assert.equal(find(sent, "link_code_pairing_wrapped_companion_ephemeral_pub").content.length, 80);
  assert.equal(find(sent, "companion_platform_display").content, "Chrome (Mac OS)");
  console.log("✅ קוד צימוד נשלח עם nonce של בייט אפס");

  handleRegRefresh(sock);
  const before = creds.advSecretKey;
  sock.ws.emit("CB:notification,type:companion_reg_refresh", refresh);
  assert.equal(creds.advSecretKey, before);
  console.log("✅ בקשת רענון לא מבטלת קוד שממתין");
}
{
  const { creds, sock } = open();
  sock.query = async () => { throw new Error("rate-overlimit"); };
  await assert.rejects(requestLinkCode(sock, "972500000001"), /rate-overlimit/);
  assert.equal(creds.me, undefined);
  assert.equal(creds.pairingCode, undefined);
  console.log("✅ קוד שסורב לא משאיר חשבון חצי-רשום");

  const seen = [];
  handleRegRefresh(sock);
  sock.ev.on("connection.update", ({ qr }) => { if (qr) seen.push(currentQr(sock, qr)); });
  const old = creds.advSecretKey;
  const qr = (ref) => `https://wa.me/settings/linked_devices#${ref},noise,identity,${old},1`;
  sock.ev.emit("connection.update", { qr: qr("ref1") });
  sock.ws.emit("CB:notification,type:companion_reg_refresh", refresh);
  sock.ev.emit("connection.update", { qr: qr("ref2") }); // הברקוד הבא של Baileys עדיין עם הסוד הישן
  assert.notEqual(creds.advSecretKey, old);
  assert.equal(seen.length, 3);
  assert.equal(seen[0], qr("ref1"));
  assert.equal(seen[1], qr("ref1").replace(old, creds.advSecretKey));
  assert.equal(seen[2], qr("ref2").replace(old, creds.advSecretKey));
  console.log("✅ הברקוד מתחדש עם הסוד החדש, גם בברקודים הבאים");
}
process.exit(0);

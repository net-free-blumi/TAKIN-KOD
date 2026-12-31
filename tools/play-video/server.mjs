// שרת הדגמה מקומי לצילום הסרטון לגוגל פליי: אותו קוד של חשבון ההדגמה, בלי נהגים ובלי וואטסאפ.
//   node tools/play-video/server.mjs <key.pem> <cert.pem>
import https from "node:https";
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { withDemoAccount } from "../../fixed-bot-server/driver-app-demo.js";

const [key, cert] = process.argv.slice(2);
const none = { handle: (req, res) => { res.statusCode = 404; res.end("{}"); }, shutdown() {} };
const app = withDemoAccount(none, {
  env: { DEMO_LOGIN_CODE: process.env.DEMO_LOGIN_CODE },
  dir: mkdtempSync(path.join(os.tmpdir(), "play-video-")),
  describeSearch: (s) => (s.live ? `כל נסיעה שהאיסוף שלה עד ${s.radiusKm} ק"מ מהמקום שבו אתה נמצא, לכל יעד` : ""),
  onError: console.error,
});

https.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
  const parts = [];
  req.on("data", (d) => parts.push(d));
  req.on("end", () => {
    try { req.body = parts.length ? JSON.parse(Buffer.concat(parts)) : {}; } catch { req.body = {}; }
    req.originalUrl = req.url;
    req.ip = "127.0.0.1";
    const started = Date.now();
    res.on("finish", () => console.log(req.method, req.url.split("?")[0], res.statusCode, `${Date.now() - started}ms`));
    app.handle(req, res, () => { res.statusCode = 404; res.end("{}"); });
  });
}).listen(8443, "127.0.0.1", () => console.log("ready"));

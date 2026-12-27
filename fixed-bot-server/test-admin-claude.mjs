// בדיקה: node fixed-bot-server/test-admin-claude.mjs <תיקיית fixed-bot-server> [claude.exe] <תיקייה זמנית>
import fs from 'fs'; import path from 'path'; import { EventEmitter } from 'events';
const dir = process.argv[2], bin = process.argv[3], H = process.argv[4];
process.env.ADMIN_REMINDERS_PATH = path.join(H, 'rem.json');
process.env.ADMIN_ACTION_PATH = path.join(H, 'act.json');
const { createAdminClaude } = await import(path.join(dir, 'admin-claude.js').replace(/^/, 'file:///'));
const { hashPin } = await import('file:///' + path.join(dir, 'admin-ai.js'));
const { addReminder, loadReminders, parseIsraelTime } = await import('file:///' + path.join(dir, 'admin-reminders.js'));
fs.rmSync(H, { recursive: true, force: true }); fs.mkdirSync(path.join(H, 'repo', '.git'), { recursive: true });
const admin = { remoteJid: '972515157166@s.whatsapp.net', fromMe: false };
const other = { remoteJid: '972500000000@s.whatsapp.net', fromMe: false };
const env = { ADMIN_AI_JIDS: '972515157166@s.whatsapp.net', CLAUDE_CODE_OAUTH_TOKEN: 'fake-token-123', ADMIN_AI_PIN_HASH: hashPin('4321'), ANTHROPIC_API_KEY: 'sk-ant-should-not-pass' };
const out = []; const send = async (t) => out.push(t);
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const gitCalls = [];
// stub: מחזיר תשובה עם READY_TO_DEPLOY
let lastSpawn;
const spawnStub = (b, args, opts) => { lastSpawn = { args, opts }; const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => c.emit('close', null, 'SIGTERM');
  setTimeout(() => { c.stdout.emit('data', JSON.stringify({ result: 'תיקנתי.\nREADY_TO_DEPLOY: כפתור חדש', session_id: 's1', is_error: false, num_turns: 3 })); c.emit('close', 0, null); }, 20); return c; };
const runStub = async (cmd, args) => { gitCalls.push(args.join(' ')); if (args[0] === 'rev-parse') return { code: 0, out: 'abc123\n', err: '' }; if (args[0] === 'diff' && args[1] === '--stat') return { code: 0, out: ' a.js | 2 +\n', err: '' }; if (args[0] === 'diff' && args[1] === '--name-only') return { code: 0, out: 'fixed-bot-server/x.txt\n', err: '' }; return { code: 0, out: '', err: '' }; };
const a = createAdminClaude({ env, botDir: '/home/ubuntu/wa-rides-bot', home: H, spawnImpl: spawnStub, runImpl: runStub, log: () => {}, groupJid: 'G1@g.us' });
const ok = (c, m) => { if (!c) { console.log('FAIL', m, out); process.exit(1); } console.log('ok', m); };
ok(!a.maybeHandle({ key: admin, text: 'שלום', send }), 'normal msg ignored');
ok(!a.maybeHandle({ key: other, text: 'מצב חכם', send }), 'other number ignored');
ok(a.maybeHandle({ key: admin, text: 'מצב חכם', send }), 'smart on'); await wait(5);
ok(a.maybeHandle({ key: admin, text: 'תוסיף כפתור', send }), 'ask'); await wait(400);
ok(!('ANTHROPIC_API_KEY' in lastSpawn.opts.env) && lastSpawn.opts.env.CLAUDE_CODE_OAUTH_TOKEN === 'fake-token-123', 'no api key in child env');
ok(out.some(t => t.includes('תיקון מוכן') && t.includes('אשר')), 'pending shown');
ok(a.state.pending?.head === 'abc123', 'pending stored');
a.maybeHandle({ key: admin, text: 'אשר 1111', send }); await wait(20);
ok(out.at(-1).includes('קוד שגוי') && a.state.pending, 'wrong pin rejected');
a.maybeHandle({ key: admin, text: 'אשר 4321', send }); await wait(300);
ok(gitCalls.some(c => c.startsWith('push ')) && out.at(-1).includes('עלה ל-main'), 'deploy pushes');
a.maybeHandle({ key: admin, text: 'מצב רגיל', send }); await wait(5);
ok(!a.maybeHandle({ key: admin, text: 'חיפוש', send }), 'back to normal');
// קבוצת התיקונים
const gk = { remoteJid: 'G1@g.us', participant: '972533333333@s.whatsapp.net', fromMe: false };
const spawnedBefore = lastSpawn;
for (const text of ['מצב חכם', 'קלוד מה המצב', 'אשר 4321']) ok(a.maybeHandleGroup({ key: gk, jid: 'G1@g.us', text, send }), 'group: stranger stopped: ' + text);
await wait(400);
ok(lastSpawn === spawnedBefore && !a.isGroupSender(gk) && out.filter(t => t.includes('רק המנהל')).length === 1, 'group: stranger never reaches claude, told once');
ok(!a.maybeHandle({ key: other, text: 'הרשה קבוצה 0533333333', send }) && !a.isGroupSender(gk), 'driver cannot allow a number');
ok(a.isGroupSender({ participant: '111@lid', participantAlt: '972515157166:3@s.whatsapp.net' }) && !a.isGroupSender({ participant: '111@lid', participantAlt: '972500000000@s.whatsapp.net' }), 'group: hidden number resolved by whatsapp only');
ok(a.maybeHandle({ key: admin, text: 'הרשה קבוצה 053-3333333', send }) && a.isGroupSender(gk), 'admin allows own second number');
ok(!a.maybeHandleGroup({ key: { ...gk, fromMe: true }, jid: 'G1@g.us', text: 'דיווח 👎', send }), 'group: bot own msg ignored');
ok(!a.maybeHandleGroup({ key: gk, jid: 'OTHER@g.us', text: 'היי', send }), 'group: other group ignored');
ok(a.maybeHandleGroup({ key: gk, jid: 'G1@g.us', text: 'למה זה נשלח?', quoted: 'נסיעה מבית שמש', send }), 'group: any message handled'); await wait(400);
ok(lastSpawn.args[1].includes('קבוצת התיקונים') && lastSpawn.args[1].includes('נסיעה מבית שמש'), 'group: quoted text in prompt');
ok(a.state.groupSessionId === 's1', 'group: own session');
ok(a.maybeHandleGroup({ key: gk, jid: 'G1@g.us', text: 'קלוד תבדוק שוב', send }), 'group: with prefix'); await wait(400);
ok(lastSpawn.args.includes('--resume') && !lastSpawn.args[1].includes('קלוד תבדוק'), 'group: prefix stripped and resumed');
// תזכורות
const t = parseIsraelTime('2026-12-17T08:00'); ok(new Date(t).toISOString() === '2026-12-17T06:00:00.000Z', 'israel winter time');
ok(new Date(parseIsraelTime('2026-07-01T08:00')).toISOString() === '2026-07-01T05:00:00.000Z', 'israel summer time');
addReminder({ at: '2030-01-01T09:00', text: 'בדיקה' }); ok(loadReminders().length === 1, 'reminder saved');
// CLI אמיתי עם טוקן מזויף: בודק שהדגלים עוברים ושהשגיאה מוצגת יפה
if (bin) {
  const out2 = []; fs.rmSync(path.join(H, 'state.json'), { force: true });
  const b = createAdminClaude({ env: { ...env, ADMIN_CLAUDE_BIN: bin }, botDir: 'C:/x/wa-rides-bot', home: H, runImpl: async () => ({ code: 0, out: '', err: '' }), log: console.log });
  b.maybeHandle({ key: admin, text: 'קלוד מה שלומך', send: async (x) => out2.push(x) });
  for (let i = 0; i < 120 && !out2.some(x => x.includes('⚠️')); i++) await wait(500);
  console.log('real CLI replies:', out2);
}
// כפתורים ואישור בשני שלבים
{
  const out3 = []; const btnSent = [];
  const send3 = async (t) => out3.push(t); send3.buttons = async (t, l) => btnSent.push([t, l]);
  fs.rmSync(path.join(H, 'state.json'), { force: true });
  let reply = 'מה לעשות?\nBUTTONS: להסיר | להשאיר';
  const sp = (b, args, opts) => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {};
    setTimeout(() => { c.stdout.emit('data', JSON.stringify({ result: reply, session_id: 's9', is_error: false })); c.emit('close', 0, null); }, 10); return c; };
  const pushed = [];
  const rs = async (cmd, args) => { if (args[0] === 'push') pushed.push(1); if (args[0] === 'rev-parse') return { code: 0, out: 'h1\n', err: '' }; if (args[0] === 'diff' && args[1] === '--stat') return { code: 0, out: ' a | 1\n', err: '' }; if (args[0] === 'diff' && args[1] === '--name-only') return { code: 0, out: 'src/x.tsx\n', err: '' }; return { code: 0, out: '', err: '' }; };
  const c = createAdminClaude({ env, botDir: '/b', home: H, spawnImpl: sp, runImpl: rs, log: () => {}, groupJid: 'G1@g.us' });
  const gk2 = { remoteJid: 'G1@g.us', participant: '972515157166@s.whatsapp.net', fromMe: false };
  c.maybeHandleGroup({ key: gk2, jid: 'G1@g.us', text: 'תסיר את התג', send: send3 }); await wait(300);
  ok(btnSent[0] && btnSent[0][1].join() === 'להסיר,להשאיר' && !btnSent[0][0].includes('BUTTONS'), 'buttons sent');
  reply = 'הסרתי.\nREADY_TO_DEPLOY: הוסר התג';
  c.maybeHandleGroup({ key: gk2, jid: 'G1@g.us', text: 'להסיר', send: send3 }); await wait(300);
  ok(btnSent[1] && btnSent[1][1].join() === 'אשר,בטל', 'approve buttons');
  c.maybeHandleGroup({ key: gk2, jid: 'G1@g.us', text: 'אשר', send: send3 }); await wait(30);
  ok(out3.at(-1).includes('קוד האישור'), 'asks for pin');
  c.maybeHandleGroup({ key: gk2, jid: 'G1@g.us', text: '4321', send: send3 }); await wait(300);
  ok(pushed.length === 1 && out3.at(-1).includes('עלה ל-main'), 'pin after button deploys');
}
// פעולה חיה שמחכה לאישור, ומחיקת הודעת הקוד
{
  const out4 = []; const removed = [];
  const send4 = async (t) => out4.push(t); send4.buttons = async (t) => out4.push(t); send4.remove = async (k) => removed.push(k.id);
  fs.rmSync(path.join(H, 'state.json'), { force: true });
  const { ACTION_PATH } = await import('file:///' + path.join(dir, 'admin-api.mjs'));
  const sp = () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.kill = () => {};
    setTimeout(() => { fs.writeFileSync(ACTION_PATH, JSON.stringify({ method: 'POST', path: '/api/sessions/disconnect', body: { phone: '9725' }, summary: 'ניתוק נהג' })); c.stdout.emit('data', JSON.stringify({ result: 'הכנתי ניתוק.', session_id: 's7', is_error: false })); c.emit('close', 0, null); }, 10); return c; };
  const d = createAdminClaude({ env, botDir: '/b', home: H, spawnImpl: sp, runImpl: async () => ({ code: 0, out: '', err: '' }), log: () => {}, groupJid: 'G1@g.us' });
  const gk3 = { remoteJid: 'G1@g.us', participant: '972515157166@s.whatsapp.net', fromMe: false, id: 'PINMSG' };
  d.maybeHandleGroup({ key: { ...gk3, id: 'Q' }, jid: 'G1@g.us', text: 'תנתק את הנהג', send: send4 }); await wait(300);
  ok(out4.at(-1).includes('פעולה שמחכה לאישור') && d.state.pending?.type === 'action', 'action pending');
  ok(!fs.existsSync(ACTION_PATH), 'action file consumed');
  d.maybeHandleGroup({ key: gk3, jid: 'G1@g.us', text: 'אשר 1111', send: send4 }); await wait(50);
  ok(removed.includes('PINMSG') && d.state.pending, 'pin msg deleted, wrong pin keeps pending');
}
// הסרת מספר מורשה, והרשימה נשמרת אחרי הפעלה מחדש
{
  fs.rmSync(path.join(H, 'state.json'), { force: true });
  const mk = () => createAdminClaude({ env, botDir: '/b', home: H, spawnImpl: spawnStub, runImpl: runStub, log: () => {}, groupJid: 'G1@g.us' });
  mk().maybeHandle({ key: admin, text: 'הרשה קבוצה 0533333333', send });
  const e = mk();
  ok(e.isGroupSender(gk), 'allowed number survives restart');
  e.maybeHandle({ key: admin, text: 'הסר קבוצה 0533333333', send });
  ok(!e.isGroupSender(gk) && !mk().isGroupSender(gk), 'removed number is blocked');
}

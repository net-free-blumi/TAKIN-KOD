#!/usr/bin/env node
// כלי ש-Claude מריץ במצב חכם כדי לנהל תזכורות למנהל.
//   node admin-reminder.mjs add "2026-12-17T08:00" "להתקשר לדוד"   (שעון ישראל)
//   node admin-reminder.mjs list
//   node admin-reminder.mjs remove 3
import { addReminder, formatIsrael, loadReminders, removeReminder } from "./admin-reminders.js";

const [cmd, a, ...rest] = process.argv.slice(2);
try {
  if (cmd === "add") {
    const r = addReminder({ at: a, text: rest.join(" ") });
    console.log(`נקבעה תזכורת ${r.id}: ${formatIsrael(r.at)} - ${r.text}`);
  } else if (cmd === "list") {
    const list = loadReminders();
    console.log(list.length ? list.map((r) => `${r.id}. ${formatIsrael(r.at)} - ${r.text}`).join("\n") : "אין תזכורות");
  } else if (cmd === "remove") {
    console.log(removeReminder(a) ? `תזכורת ${a} נמחקה` : `אין תזכורת ${a}`);
  } else {
    console.log('שימוש: add "YYYY-MM-DDTHH:MM" "טקסט" | list | remove <id>');
    process.exitCode = 2;
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}

// עריכה ידידותית של נוסח הודעה, עם תצוגה חיה שנראית בדיוק כמו בוואטסאפ.
// משמש לנסיעה שמפיצים, להתראה על נסיעה ולהודעת התודה.
// הנוסח נשמר בשרת כטקסט עם שדות כמו {נסיעה}. כאן הנהג רואה "מעל הנסיעה" / "מתחת לנסיעה" וכפתורי הוספה.
window.createWaEditor = function createWaEditor(ctx) {
  'use strict';

  const { h, button, toast, sheet, closeSheet, api } = ctx;
  const LINE = '━━━━━━━━━━━━━━';

  // עיצוב של וואטסאפ: *מודגש* _נטוי_ ~קו חוצה~ ```קוד```
  const escape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  function format(text) {
    const wrap = (s, mark, tag) => s.replace(new RegExp(`(^|[\\s(.,!?:])\\${mark}([^\\${mark}\\n]+?)\\${mark}(?=$|[\\s).,!?:])`, 'gm'), `$1<${tag}>$2</${tag}>`);
    let out = escape(text).replace(/```([\s\S]+?)```/g, '<code>$1</code>');
    out = wrap(out, '*', 'b');
    out = wrap(out, '_', 'i');
    out = wrap(out, '~', 's');
    return out;
  }

  // בועת וואטסאפ. out = הודעה שאתה שולח (ירוקה), אחרת הודעה שמגיעה אליך (לבנה)
  function bubble(text, { out = true, sender = '' } = {}) {
    const body = h('div', { className: 'wa-text' });
    const meta = h('span', { className: 'wa-meta' });
    const box = h('div', { className: `wa-bubble ${out ? 'out' : 'in'}` }, sender ? h('div', { className: 'wa-sender' }, sender) : null, body, meta);
    const set = (value) => {
      const empty = !String(value || '').trim();
      body.innerHTML = empty ? '<span class="wa-empty">(ההודעה ריקה)</span>' : format(value);
      const d = new Date();
      meta.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}${out ? ' ✓✓' : ''}`;
    };
    set(text);
    const chat = h('div', { className: 'wa-chat' }, box);
    chat.set = set;
    return chat;
  }

  // מילוי שדות. רגיל: שורה נשמטת רק כשכל השדות בה ריקים. strict: כשאחד מהם ריק (כמו בהודעת התודה)
  function fill(template, values, { strict = false } = {}) {
    const field = /\{([^{}]{1,12})\}/g;
    const known = (k) => Object.prototype.hasOwnProperty.call(values, k);
    return String(template || '').split('\n')
      .filter((line) => {
        const keys = [...line.matchAll(field)].map((m) => m[1].trim()).filter(known);
        if (!keys.length) return true;
        return strict ? keys.every((k) => values[k]) : keys.some((k) => values[k]);
      })
      .map((line) => line.replace(field, (all, k) => (known(k.trim()) ? String(values[k.trim()]) : all)))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  // הכנסת טקסט במקום הסמן, בשורה משלו
  function insertLine(area, text) {
    const at = area.selectionStart ?? area.value.length;
    const end = area.selectionEnd ?? at;
    const before = area.value.slice(0, at);
    const after = area.value.slice(end);
    const pre = before && !before.endsWith('\n') ? '\n' : '';
    const post = after && !after.startsWith('\n') ? '\n' : '';
    area.value = `${before}${pre}${text}${post}${after}`;
    const caret = (before + pre + text).length;
    area.focus();
    area.setSelectionRange(caret, caret);
  }
  // עטיפת הטקסט המסומן ב-*...* וכו'
  function wrapSelection(area, mark) {
    const a = area.selectionStart ?? 0;
    const b = area.selectionEnd ?? a;
    const picked = area.value.slice(a, b) || 'טקסט';
    area.value = `${area.value.slice(0, a)}${mark}${picked}${mark}${area.value.slice(b)}`;
    area.focus();
    area.setSelectionRange(a + 1, a + 1 + picked.length);
  }

  // פירוק הנוסח: מה שמעל שורת הנסיעה, השורה עצמה, ומה שמתחתיה
  function split(template) {
    const lines = String(template || '{נסיעה}').replace(/\r\n/g, '\n').split('\n');
    let i = lines.findIndex((l) => l.includes('{נסיעה}'));
    if (i < 0) i = lines.length;
    return {
      above: lines.slice(0, i).join('\n').replace(/\s+$/, ''),
      ride: lines[i] ?? '{נסיעה}',
      below: lines.slice(i + 1).join('\n').replace(/^\s*\n/, '').replace(/\s+$/, ''),
    };
  }
  const join = ({ above, ride, below }) => [above.trim() ? above.replace(/\s+$/, '') : null, ride, below.trim() ? below.replace(/\s+$/, '') : null]
    .filter((x) => x !== null).join('\n');

  /**
   * חלון עריכה: מעל הנסיעה / מתחת לנסיעה, כפתורי הוספה, ותצוגה חיה.
   * opts: title, note, template (הנוכחי, "" = ברירת מחדל), defaultTemplate, fields [{key,label,hint}],
   *       values() ערכים לדוגמה, out (בועה ירוקה), sender, belowHint, save(template) async
   */
  function open(opts) {
    const parts = split(opts.template || opts.defaultTemplate);
    const above = h('textarea', { className: 'wa-area', rows: 2, maxLength: 500, value: parts.above, placeholder: opts.aboveHint || 'לדוגמה: 🚕 נסיעה פנויה' });
    above.setAttribute('aria-label', 'שורות מעל הנסיעה');
    const below = h('textarea', { className: 'wa-area', rows: 3, maxLength: 500, value: parts.below, placeholder: opts.belowHint || 'לדוגמה: 🚖 תחנת מוניות הדר · 02-1234567' });
    below.setAttribute('aria-label', 'שורות מתחת לנסיעה');
    let target = below;
    above.onfocus = () => { target = above; };
    below.onfocus = () => { target = below; };

    const template = () => join({ above: above.value, ride: parts.ride, below: below.value });
    const preview = bubble('', { out: opts.out !== false, sender: opts.sender });
    const draw = () => preview.set(fill(template(), opts.values()));
    above.oninput = draw;
    below.oninput = draw;
    draw();

    const add = (text) => () => {
      insertLine(target, text);
      draw();
    };
    const chips = h('div', { className: 'chips wa-chips' },
      button('➖ קו מפריד', add(LINE), 'chip'),
      (opts.fields || []).map((f) => button(f.label, add(`{${f.key}}`), 'chip')),
      button('𝗕 מודגש', () => { wrapSelection(target, '*'); draw(); }, 'chip'),
      button('𝘐 נטוי', () => { wrapSelection(target, '_'); draw(); }, 'chip'));
    const legend = (opts.fields || []).filter((f) => f.hint).map((f) => `{${f.key}} = ${f.hint}`).join(' · ');

    sheet(
      h('h2', null, opts.title),
      opts.note ? h('p', { className: 'muted' }, opts.note) : null,
      h('p', { className: 'wa-caption' }, '👁️ כך זה ייראה בוואטסאפ'),
      preview,
      h('label', { className: 'wa-label' }, '⬆️ מעל הנסיעה (לא חובה)'),
      above,
      h('div', { className: 'wa-ride-pill' }, '🚕 כאן נכנסים פרטי הנסיעה, בדיוק כמו שנכתבו'),
      h('label', { className: 'wa-label' }, '⬇️ מתחת לנסיעה (לא חובה)'),
      below,
      h('p', { className: 'muted' }, 'הוספה מהירה (נכנס איפה שהסמן):'),
      chips,
      legend ? h('p', { className: 'muted small' }, `${legend}. שורה עם שדה ריק לא נשלחת.`) : null,
      button('💾 שמור', async () => {
        const t = template();
        await opts.save(t.trim() === String(opts.defaultTemplate).trim() ? '' : t);
        closeSheet();
        toast('נשמר. מעכשיו כך זה ייראה');
      }, 'primary wide'),
      button('↩️ חזרה לברירת המחדל', () => {
        const d = split(opts.defaultTemplate);
        above.value = d.above;
        below.value = d.below;
        draw();
        toast('חזר לברירת המחדל. לחץ "שמור" כדי לשמור');
      }, 'link wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  // ---------- נוסח ההודעות של הנהג (מהשרת, פעם אחת) ----------
  let style = null;
  async function loadStyle(force = false) {
    if (style && !force) return style;
    style = (await api('GET', '/style')).style;
    return style;
  }
  async function saveStyle(key, template) {
    style = (await api('POST', '/style', { [key]: template })).style;
    return style;
  }

  const POST_FIELDS = [
    { key: 'מפיץ', label: '👤 השם והטלפון שלי', hint: 'השם והטלפון שלך' },
    { key: 'מספר', label: '🔢 מספר הנסיעה', hint: 'מספר ההפצה' },
  ];
  const ALERT_FIELDS = [
    { key: 'סדרן', label: '📞 הסדרן', hint: 'שם וטלפון הסדרן' },
    { key: 'קבוצה', label: '👥 הקבוצה', hint: 'מאיזו קבוצה' },
    { key: 'בקשה', label: '✋ איך מבקשים', hint: 'הסבר קצר איך מבקשים' },
    { key: 'מספר', label: '🔢 מספר נסיעה', hint: 'מספר רץ' },
  ];

  // נסיעה שאתה מפיץ לקבוצות. rideText: מה שכתבת עכשיו (לתצוגה), אם יש
  async function editPost({ rideText = '', onSaved = null } = {}) {
    const s = await loadStyle();
    open({
      title: '✍️ איך הנסיעה שלך נראית בקבוצות',
      note: 'ברירת המחדל: רק פרטי הנסיעה. אפשר להוסיף קבוע מעל או מתחת, למשל שם התחנה והטלפון שלך. נשמר לתמיד, לכל הפצה.',
      template: s.post,
      defaultTemplate: s.defaults.post,
      fields: POST_FIELDS,
      values: () => ({ ...(s.samples?.post || {}), ...(rideText.trim() ? { 'נסיעה': rideText.trim() } : {}) }),
      out: true,
      save: async (t) => {
        await saveStyle('post', t);
        if (onSaved) onSaved();
      },
    });
  }

  async function editAlert({ onSaved = null } = {}) {
    const s = await loadStyle();
    open({
      title: '🔔 איך נראית התראה על נסיעה',
      note: 'כך הבוט שולח לך נסיעה בוואטסאפ. אפשר להוסיף, להוריד ולסדר שורות.',
      template: s.alert,
      defaultTemplate: s.defaults.alert,
      fields: ALERT_FIELDS,
      values: () => s.samples?.alert || {},
      out: false,
      sender: 'תפסתי בוט',
      aboveHint: 'לדוגמה: 🔔 נסיעה חדשה',
      belowHint: 'לדוגמה: {קבוצה}',
      save: async (t) => {
        await saveStyle('alert', t);
        if (onSaved) onSaved();
      },
    });
  }

  // תצוגת הנוסח הנוכחי (לכרטיס במסך)
  function postPreview(rideText = '') {
    if (!style) return null;
    const values = { ...(style.samples?.post || {}), ...(rideText.trim() ? { 'נסיעה': rideText.trim() } : {}) };
    return fill(style.post || style.defaults.post, values);
  }
  function alertPreview() {
    if (!style) return null;
    return fill(style.alert || style.defaults.alert, style.samples?.alert || {});
  }

  return { bubble, fill, format, insertLine, wrapSelection, open, loadStyle, saveStyle, editPost, editAlert, postPreview, alertPreview, style: () => style };
};

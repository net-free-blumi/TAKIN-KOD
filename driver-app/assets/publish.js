// לשונית "הפצה": הנהג מפיץ נסיעה לקבוצות שלו בוואטסאפ, רואה מי ביקש, ונותן.
// השרת שולח קבוצה אחרי קבוצה, ועוצר כשמישהו עונה על הנסיעה בציטוט (ride-publisher.js).
window.createPublish = function createPublish(ctx) {
  'use strict';

  const { h, icon, button, toggle, segments, toast, sheet, closeSheet, api, native } = ctx;
  const STATE_LABEL = {
    sending: 'בשליחה',
    done: 'נשלחה לכל הקבוצות',
    stopped: 'נעצרה',
    paused: 'מושהית',
    queued: 'בתור',
  };
  const STOP_LABEL = {
    request: 'נעצרה: מישהו ביקש',
    manual: 'עצרת אותה',
    given: 'נתת את הנסיעה',
    disconnected: 'הוואטסאפ התנתק',
    error: 'נעצרה בגלל תקלה',
    restart: 'מושהית: השרת עלה מחדש',
  };

  let data = null;
  let error = '';
  let page = null; // null | { list: n }
  let draft = { text: '', customer: '', list: 1 };
  let groups = null; // כל הקבוצות, לעריכת רשימה
  let groupsError = '';
  let filter = '';
  let seq = 0;
  let timer = null;

  const local = (p) => {
    const d = String(p || '').replace(/\D/g, '');
    return d.startsWith('972') ? `0${d.slice(3)}` : d;
  };
  const shownLists = () => {
    const lists = data?.lists || [];
    if (!lists.some((l) => l.used !== undefined)) return lists;
    const empty = lists.find((l) => !l.used);
    return [...lists.filter((l) => l.used), ...(empty ? [empty] : [])];
  };
  const sending = () => Boolean(data?.jobs?.some((j) => j.state === 'sending' || j.state === 'queued'));
  const recent = () => Boolean(data?.jobs?.some((j) => Date.now() - j.createdAt < 30 * 60 * 1000));

  async function load() {
    const mine = ++seq;
    try {
      const [body] = await Promise.all([api('GET', '/publish'), ctx.wa.style() ? null : ctx.wa.loadStyle().catch(() => null)]);
      if (mine !== seq) return;
      data = body;
      error = '';
    } catch (err) {
      if (mine !== seq || err.status === 401) return;
      error = err.message;
    }
    ctx.refreshTab('publish');
    schedule();
  }

  // בזמן שליחה: רענון כל 3 שניות. הפצה מהחצי שעה האחרונה: כל 6 (מבקשים חדשים). אחרת כל 20. רק כשהלשונית פתוחה
  function schedule() {
    clearTimeout(timer);
    if (!ctx.isTab('publish')) return;
    timer = setTimeout(() => {
      if (ctx.isTab('publish') && !document.hidden) load();
    }, sending() ? 3000 : recent() ? 6000 : 20000);
  }

  async function act(path, body, message) {
    const result = await api('POST', path, body);
    if (message) toast(message);
    await load();
    return result;
  }

  // ---------- המסך הראשי ----------

  function composer() {
    const lists = data.lists.filter((l) => l.groups.length);
    if (!lists.some((l) => l.no === draft.list) && lists.length) draft.list = lists[0].no;
    const text = h('textarea', {
      id: 'publish-text', rows: 5, maxLength: 1000, value: draft.text,
      placeholder: 'פרטי הנסיעה, כמו שהיית כותב בקבוצה.\nלדוגמה: שמש ים 180 עכשיו',
    });
    // תצוגה חיה: בדיוק מה שייצא לקבוצות, כולל התוספת הקבועה שלך
    const preview = ctx.wa.bubble('');
    const previewBox = h('div', { className: 'wa-live' }, h('p', { className: 'wa-caption' }, '👁️ כך זה ייצא לקבוצות'), preview);
    const drawPreview = () => {
      const out = ctx.wa.postPreview(draft.text);
      previewBox.hidden = !draft.text.trim() || out === null;
      if (out !== null) preview.set(out);
    };
    text.oninput = () => { draft.text = text.value; drawPreview(); };
    drawPreview();
    const st = ctx.wa.style();
    const custom = Boolean(st?.post);
    const styleRow = button([
      h('div', null,
        h('strong', null, custom ? '✍️ התוספת הקבועה שלך' : '✍️ להוסיף חתימה קבועה'),
        h('span', null, custom ? 'נוספת לכל הפצה. לחץ לעריכה' : "עכשיו: רק פרטי הנסיעה. אפשר להוסיף תחנה, טלפון וכו'")),
      icon('edit')],
    () => ctx.wa.editPost({ rideText: draft.text, onSaved: () => ctx.render() }), 'field');
    const customer = h('input', { id: 'publish-customer', type: 'tel', inputMode: 'tel', value: draft.customer, placeholder: 'טלפון הלקוח (לא חובה)', autocomplete: 'off' });
    customer.setAttribute('aria-label', 'טלפון הלקוח');
    customer.oninput = () => { draft.customer = customer.value; };

    const go = button([icon('send'), h('span', null, 'הפץ עכשיו')], () => {
      if (draft.text.trim().length < 3) throw new Error('כתוב את פרטי הנסיעה');
      const list = data.lists.find((l) => l.no === draft.list);
      sheet(
        h('h2', null, `להפיץ ל-${list.groups.length} קבוצות?`),
        ctx.wa.postPreview(draft.text) !== null ? ctx.wa.bubble(ctx.wa.postPreview(draft.text)) : h('p', { className: 'ride-text' }, draft.text.trim()),
        h('p', { className: 'muted' }, `רשימה: ${list.name}. קבוצה כל 8–15 שניות, מהוואטסאפ שלך.`),
        button('כן, להפיץ', async () => {
          await api('POST', '/publish/start', { text: draft.text, list: draft.list, customerPhone: draft.customer || undefined });
          // מנקים לפני הרענון, כדי שהטקסט לא יישאר בתיבה
          draft = { text: '', customer: '', list: draft.list };
          closeSheet();
          toast('ההפצה התחילה');
          await load();
        }, 'primary wide'),
        button('ביטול', closeSheet, 'wide'));
    }, 'primary wide publish-go');
    go.disabled = !lists.length || !data.connected;

    return h('section', { className: 'section' },
      h('h2', null, 'נסיעה להפצה'),
      text,
      previewBox,
      styleRow,
      customer,
      h('p', { className: 'muted' }, 'המספר לא יפורסם. הוא נשלח רק למי שתיתן לו את הנסיעה.'),
      // 2-3 רשימות: כפתורי בחירה. יותר: שבבים שנשברים לשורות
      lists.length > 1 && lists.length <= 3
        ? segments(lists.map((l) => [l.no, `${l.name} (${l.groups.length})`]), draft.list, (no) => { draft.list = no; ctx.refreshTab('publish'); })
        : null,
      lists.length > 3
        ? h('div', { className: 'chips list-pick' }, lists.map((l) => button(`${l.name} (${l.groups.length})`, () => {
          draft.list = l.no;
          ctx.refreshTab('publish');
        }, l.no === draft.list ? 'chip selected' : 'chip')))
        : null,
      lists.length ? null : h('p', { className: 'notice' }, 'כל רשימות ההפצה ריקות. בחר קבוצות למטה.'),
      go,
      h('p', { className: 'muted' }, 'כשמישהו עונה על הנסיעה בציטוט באחת הקבוצות, השליחה לשאר נעצרת והוא מופיע כאן.'));
  }

  const REQ_STATUS = { given: '🤝 קיבל ממך', done: '✅ ביצע', cancelled: '❌ בסוף לא' };

  function confirmSheet(title, note, yes, action) {
    sheet(
      h('h2', null, title),
      note ? h('p', { className: 'muted' }, note) : null,
      button(yes, async () => {
        await action();
        closeSheet();
      }, 'primary wide'),
      button('ביטול', closeSheet, 'wide'));
  }

  // "מ" / "ס" שהמבקש כתב לך (בפרטי, או בציטוט בקבוצה) אחרי שקיבל ממך את הנסיעה
  const SIGNAL = { calling: '📞 מתקשר ללקוח', agreed: '🤝 סגר עם הלקוח' };

  // מה המצב ומה הצעד הבא, במשפט אחד מעל הכפתורים
  function requesterHint(job, r) {
    if (r.status === 'given') {
      if (r.signal === 'agreed') return { text: `כתב "ס": סגר עם הלקוח ולוקח את הנסיעה. כשזה נכון, סמן ✅ ביצע.`, cls: 'ok' };
      if (r.signal === 'calling') return { text: 'כתב "מ": מתקשר עכשיו ללקוח.', cls: '' };
      return { text: 'קיבל ממך את הנסיעה. כשהוא מבצע, סמן ✅ ביצע.', cls: '' };
    }
    if (r.status === 'done' && !r.thanked && !job.closed) return { text: 'הנסיעה בוצעה. שלח לו תודה עם העמלה, או סגור בלי תשלום.', cls: '' };
    if (r.status === 'done' && r.thanked && r.paidFee && !r.feePaid) return { text: `מחכה לעמלה של ${r.paidFee} ₪. כשהכסף הגיע אליך (ביט, העברה וכו'), סמן ✅ שילם.`, cls: 'wait' };
    return null;
  }

  // כפתור קטן עם אייקון ושם מתחת, לשורת הכלים
  function tool(glyph, label, action, aria, cls = '') {
    return button([typeof glyph === 'string' ? h('span', { className: 'tool-glyph' }, glyph) : glyph, h('span', { className: 'tool-label' }, label)],
      action, `req-tool ${cls}`.trim(), aria);
  }

  function requesterRow(job, r) {
    // שורה ראשונה: הצעד הבא, בכפתורים גדולים עם מילים. שורה שנייה: כלים קטנים עם שם
    const main = [];
    const tools = [];
    const free = !job.doneBy && !job.closed;
    if (free && (r.status === '' || r.status === 'cancelled')) {
      main.push(button(job.givenTo ? '🤝 תן לו במקום' : '🤝 תן לו את הנסיעה', () => confirmSheet(
        `לתת את הנסיעה ל${r.name}?`,
        (job.customerPhone ? 'הוא יקבל ממך בפרטי את פרטי הנסיעה ואת מספר הלקוח.' : 'הוא יקבל ממך בפרטי את פרטי הנסיעה.') +
          (job.givenTo ? ' מי שקיבל קודם יסומן "לא לקח".' : ''),
        'כן, לתת',
        () => act('/publish/give', { id: job.id, n: r.n }, `נשלח ל${r.name}`)), 'primary'));
    }
    if (r.status === 'given' && !job.closed) {
      main.push(button('✅ ביצע', () => act('/publish/outcome', { id: job.id, n: r.n, status: 'done' }, `${r.name} ביצע`), 'primary'));
      main.push(button('❌ בסוף לא', () => act('/publish/outcome', { id: job.id, n: r.n, status: 'cancelled' }, 'סומן "בסוף לא". הנסיעה פנויה שוב')));
    }
    if (r.status === 'done' && !r.thanked && !job.closed) {
      main.push(button(job.fee ? `💰 תודה ועמלה ${job.fee} ₪` : '💰 שלח תודה', () => thanksSheet(job, r), 'primary'));
      main.push(button('🔒 בלי תשלום', () => closeJobSheet(job)));
    }
    // אחרי תודה עם עמלה: סימון ששילם (או ביטול הסימון)
    if (r.thanked && r.paidFee && r.status === 'done') {
      main.push(r.feePaid
        ? button('↩️ בעצם לא שילם', () => act('/publish/fees/paid', { key: `${job.id}:${r.n}`, paid: false }, 'הסימון בוטל'))
        : button(`✅ שילם ${r.paidFee} ₪`, () => act('/publish/fees/paid', { key: `${job.id}:${r.n}` }, `${r.name} שילם`), 'primary'));
    }
    if (r.canChat) tools.push(tool(icon('chat'), "צ'אט", () => ctx.openPerson(job.id, r.n), `צ'אט עם ${r.name}`));
    if (r.phone) tools.push(tool(icon('phone'), 'חייג', () => native.dial(local(r.phone)), `חייג ל${r.name}`));
    if (r.phone || r.canChat) tools.push(tool('👥', 'קבוצות', () => sharedGroupsSheet(job, r), `הקבוצות המשותפות עם ${r.name}`));
    // סימנת "ביצע" ובסוף לא הבאת לו: מחזירים ל"בסוף לא" (גם אחרי סגירה)
    if (r.status === 'done') {
      tools.push(tool('↩️', 'לא ביצע', () => confirmSheet(`לסמן ש${r.name} בסוף לא ביצע?`,
        r.thanked ? 'הודעת התודה כבר נשלחה לו, והיא לא נמחקת. רק הסימון אצלך משתנה.' : 'לא נשלחת לו שום הודעה. הנסיעה תחזור להיות פנויה.',
        'כן, בסוף לא', () => act('/publish/outcome', { id: job.id, n: r.n, status: 'cancelled' }, 'סומן "בסוף לא"')), `סמן ש${r.name} בסוף לא ביצע`));
    }
    tools.push(tool('🗑️', 'הסר', () => dismissSheet(job, r), `הסר את הבקשה של ${r.name}`, 'danger'));
    const where = r.private ? (r.group ? `בפרטי, על ${r.group}` : 'בפרטי') : r.group;
    const hint = requesterHint(job, r);
    const showSignal = r.signal && r.status === 'given';
    return h('div', { className: `requester ${r.status || 'new'}` },
      h('div', { className: 'requester-head' },
        h('strong', null, r.name),
        r.status ? h('span', { className: `req-state ${r.status}` }, REQ_STATUS[r.status] + (r.thanked ? (r.paidFee ? (r.feePaid ? ' · 💰 שילם' : ' · 💰 לא שילם עדיין') : ' · 💰') : '')) : null,
        r.takenSent ? h('span', { className: 'req-state' }, 'קיבל נ') : null),
      showSignal ? h('div', { className: `req-signal ${r.signal}` }, SIGNAL[r.signal] + (r.signalAt ? ` · ${ctx.clock(r.signalAt)}` : '')) : null,
      h('div', { className: 'muted' }, [r.phone ? local(r.phone) : '', where, ctx.clock(r.at)].filter(Boolean).join(' · ')),
      r.text ? h('div', { className: 'requester-text' }, `"${r.text}"`) : null,
      !r.quoted ? h('div', { className: 'muted' }, r.private
        ? 'כתב בפרטי בלי ציטוט. ודא שזה על הנסיעה הזו.'
        : 'כתב בקבוצה בלי ציטוט, מיד אחרי ההפצה שלך. ודא שזה על הנסיעה הזו.') : null,
      hint ? h('div', { className: `req-hint ${hint.cls}` }, hint.text) : null,
      main.length ? h('div', { className: 'req-main' }, main) : null,
      h('div', { className: 'req-tools' }, tools));
  }

  // הסרת בקשה: "לא רוצה לתת לו". לא נשלחת לו שום הודעה, והוא עובר ל"הוסרו" (אפשר להחזיר)
  function dismissSheet(job, r) {
    const note = ['לא נשלחת לו שום הודעה, וגם לא "נ" לשאר.'];
    if (r.status === 'given' || r.status === 'done') note.push('הוא יסומן "בסוף לא", והנסיעה תחזור להיות פנויה.');
    note.push('אפשר להחזיר אותו מ"הוסרו" שבתחתית.');
    confirmSheet(`להסיר את הבקשה של ${r.name}?`, note.join(' '), '🗑️ כן, להסיר',
      () => act('/publish/dismiss', { id: job.id, n: r.n }, 'הבקשה הוסרה'));
  }

  function dismissedList(job, list) {
    return h('details', { className: 'requesters-dismissed' },
      h('summary', { className: 'muted' }, `🗑️ הוסרו (${list.length})`),
      list.map((r) => h('div', { className: 'requester dismissed' },
        h('div', { className: 'requester-head' },
          h('strong', null, r.name),
          r.status === 'cancelled' ? h('span', { className: 'req-state cancelled' }, REQ_STATUS.cancelled) : null),
        h('div', { className: 'muted' }, [r.phone ? local(r.phone) : '', r.private ? 'בפרטי' : r.group, ctx.clock(r.at)].filter(Boolean).join(' · ')),
        h('div', { className: 'actions' },
          button('↩️ החזר', () => act('/publish/dismiss', { id: job.id, n: r.n, on: false }, `${r.name} חזר לרשימה`)),
          r.phone ? button(icon('phone'), () => native.dial(local(r.phone)), 'more', `חייג ל${r.name}`) : null))));
  }

  function jobLabel(job) {
    const done = job.requesters[job.doneBy - 1];
    const given = job.requesters.find((r) => r.status === 'given');
    if (done) return { text: `✅ ${done.name} ביצע${job.closed ? ' · 🔒 סגורה' : ''}`, cls: 'done' };
    if (job.closed) return { text: '🔒 סגורה', cls: 'done' };
    if (given) return { text: `🤝 אצל ${given.name}`, cls: 'done' };
    if (job.state === 'queued') return { text: '⏳ בתור', cls: '' };
    if (job.state === 'sending') return { text: '🚀 בשליחה', cls: '' };
    if (job.state === 'done') return { text: 'נשלחה לכל הקבוצות', cls: 'done' };
    return { text: STOP_LABEL[job.stopReason] || STATE_LABEL[job.state] || job.state, cls: '' };
  }

  // הודעת תודה למי שביצע. באחוזים: המחיר מהנסיעה, ואפשר לתקן אותו כאן, והעמלה מחושבת לבד
  // שלוש דרכים לעמלה: לפי ההגדרה (קבוע או אחוז), סכום שאתה מקליד עכשיו, או בלי תשלום בכלל (סגירה)
  function thanksSheet(job, r) {
    const s = data.settings || {};
    const percent = s.feeMode === 'percent' && s.percent > 0;
    let mode = 'setting';
    const price = h('input', { type: 'number', inputMode: 'decimal', className: 'number', value: job.price || '', placeholder: 'מחיר הנסיעה ב-₪' });
    price.setAttribute('aria-label', 'מחיר הנסיעה');
    const manual = h('input', { id: 'thanks-fee', type: 'number', inputMode: 'decimal', className: 'number', value: job.manualFee ?? '', placeholder: 'לדוגמה 3' });
    manual.setAttribute('aria-label', 'סכום העמלה');
    const calc = h('p', { className: 'notice' });
    const update = () => {
      const p = Number(price.value) || 0;
      calc.textContent = p ? `${s.percent}% מ-${p} ₪ = ${Math.round(p * s.percent) / 100} ₪` : 'כתוב את מחיר הנסיעה כדי לחשב את העמלה';
    };
    price.oninput = update;
    if (percent) update();
    const settingPart = h('div', null,
      percent ? [h('label', { className: 'muted' }, 'מחיר הנסיעה (₪)'), price, calc] : null,
      !percent && s.fee ? h('p', { className: 'notice' }, `עמלה קבועה: ${s.fee} ₪`) : null,
      !s.fee && !percent ? h('p', { className: 'muted' }, 'אין עמלה מוגדרת: נשלחת רק תודה. אפשר לקבוע ב"תשלום ועמלה", או לבחור "סכום אחר".') : null);
    const manualPart = h('div', null, h('label', { className: 'muted', htmlFor: 'thanks-fee' }, 'כמה עמלה על הנסיעה הזו (₪)'), manual);
    const modes = h('div');
    const drawMode = () => {
      modes.replaceChildren(segments([['setting', percent ? `${s.percent}% מהנסיעה` : s.fee ? `קבוע ${s.fee} ₪` : 'לפי ההגדרה'], ['manual', 'סכום אחר']], mode, (m) => {
        mode = m;
        drawMode();
        if (m === 'manual') manual.focus();
      }));
      settingPart.hidden = mode !== 'setting';
      manualPart.hidden = mode !== 'manual';
    };
    drawMode();
    sheet(
      h('h2', null, `הודעת תודה ל${r.name}`),
      modes,
      settingPart,
      manualPart,
      h('p', { className: 'muted' }, 'ההודעה נשלחת לו מהוואטסאפ שלך, עם כל הנסיעה, מספר הנסיעה, הסכום ואמצעי התשלום שלך.'),
      button('שלח', async () => {
        const body = { id: job.id, n: r.n };
        if (mode === 'manual') {
          if (manual.value === '' || !(Number(manual.value) >= 0)) throw new Error('כתוב את סכום העמלה');
          body.fee = Number(manual.value);
        } else if (percent) {
          if (!(Number(price.value) > 0)) throw new Error('כתוב את מחיר הנסיעה, או בחר "סכום אחר"');
          body.price = Number(price.value);
        }
        await api('POST', '/publish/thanks', body);
        closeSheet();
        toast('ההודעה נשלחה');
        await load();
      }, 'primary wide'),
      button('🔒 סגור בלי תשלום ובלי הודעה', () => closeJobSheet(job), 'wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  // סגירה: הנסיעה גמורה, בלי תשלום ובלי הודעה לאף אחד. מבקשים חדשים כבר לא נקלטים
  // באילו מהקבוצות שלך המבקש נמצא. קודם אלה שהנסיעה הזו נשלחה אליהן
  async function sharedGroupsSheet(job, r) {
    toast('בודק בקבוצות שלך...');
    const { groups } = await api('POST', '/publish/shared-groups', { id: job.id, n: r.n });
    const sent = groups.filter((g) => g.sent);
    const rest = groups.filter((g) => !g.sent);
    const list = (items) => h('ul', { className: 'shared-groups' }, items.map((g) => h('li', null, g.name)));
    sheet(
      h('h2', null, `👥 הקבוצות המשותפות עם ${r.name}`),
      h('p', { className: 'muted' }, [r.phone ? local(r.phone) : '', r.group ? `ביקש מ: ${r.group}${r.private ? ' (בפרטי)' : ''}` : ''].filter(Boolean).join(' · ')),
      groups.length ? null : h('p', null, r.phone ? 'לא מצאתי אותו באף קבוצה שלך.' : 'לא מצאתי אותו באף קבוצה שלך. המספר שלו מוסתר, אז ייתכן שפספסתי.'),
      sent.length ? h('h3', null, `🚕 קיבלו את הנסיעה הזו (${sent.length})`) : null,
      sent.length ? list(sent) : null,
      rest.length ? h('h3', null, `${sent.length ? 'עוד קבוצות משותפות' : 'קבוצות משותפות'} (${rest.length})`) : null,
      rest.length ? list(rest) : null,
      button('סגור', closeSheet, 'wide'));
  }

  function takenSheet(job) {
    confirmSheet(`לשלוח "נ" ל-${job.takenPending} מבקשים?`,
      'כל מי שביקש ולא קיבל את הנסיעה יקבל ממך בפרטי "נ" (נתפס), עם ציטוט של הבקשה שלו. מי שקיבל את הנסיעה לא יקבל.',
      '📢 כן, לשלוח', async () => {
        const result = await api('POST', '/publish/taken', { id: job.id });
        toast(result.failed ? `נשלח ל-${result.sent}. ל-${result.failed} לא הצלחתי` : `נשלח "נ" ל-${result.sent} מבקשים`);
        await load();
      });
  }

  function closeJobSheet(job) {
    confirmSheet('לסגור את הנסיעה בלי תשלום?', 'לא נשלחת שום הודעה. מי שקיבל ממך את הנסיעה יסומן "ביצע", ומבקשים חדשים כבר לא ייקלטו.',
      '🔒 כן, לסגור', () => act('/publish/close', { id: job.id }, 'הנסיעה נסגרה'));
  }

  function editSheet(job) {
    const text = h('textarea', { id: 'publish-edit', rows: 5, maxLength: 1000, value: job.text });
    const customer = h('input', { type: 'tel', inputMode: 'tel', value: job.customerPhone || '', placeholder: 'טלפון הלקוח (לא חובה)' });
    customer.setAttribute('aria-label', 'טלפון הלקוח');
    const price = h('input', { type: 'number', inputMode: 'decimal', className: 'number', value: job.price || '', placeholder: 'מחיר הנסיעה ב-₪ (לא חובה)' });
    price.setAttribute('aria-label', 'מחיר הנסיעה');
    sheet(
      h('h2', null, 'עריכת ההפצה'),
      text,
      customer,
      price,
      h('p', { className: 'muted' }, 'העריכה חלה מעכשיו: הודעות שכבר נשלחו לקבוצות לא משתנות. קבוצות שעוד לא קיבלו, ו"הפץ שוב", יקבלו את הנוסח החדש.'),
      button('שמור', async () => {
        const result = await api('POST', '/publish/edit', { id: job.id, text: text.value, customerPhone: customer.value, price: price.value || 0 });
        closeSheet();
        toast(result.pending ? `נשמר. ${result.pending} קבוצות יקבלו את הנוסח החדש` : 'נשמר');
        await load();
      }, 'primary wide'),
      button('ביטול', closeSheet, 'wide'));
  }

  function moreSheet(job) {
    sheet(
      h('h2', null, 'פעולות'),
      button('✏️ עריכה (מעכשיו והלאה)', () => editSheet(job), 'wide'),
      job.closed ? null : button('🔒 סגור בלי תשלום', () => closeJobSheet(job), 'wide'),
      button('🔁 הפץ שוב לכל הרשימה', () => confirmSheet('להפיץ שוב?', 'הודעה חדשה תצא לכל הקבוצות ברשימה.', 'כן, להפיץ',
        () => act('/publish/republish', { id: job.id }, 'ההפצה יצאה שוב')), 'wide'),
      button('🧹 מחק מהרשימה שלי', () => confirmSheet('למחוק את ההפצה מהרשימה?', 'ההודעות בקבוצות נשארות. מבקשים חדשים כבר לא יגיעו.', 'כן, למחוק',
        () => act('/publish/delete', { id: job.id }, 'נמחקה')), 'wide danger'),
      button('סגור', closeSheet, 'wide'));
  }

  function jobCard(job) {
    const total = job.groups.length;
    const failed = job.groups.filter((g) => g.status === 'failed').length;
    const label = jobLabel(job);
    const bar = h('div', { className: 'progress' }, h('span', { style: `width:${Math.round((job.sent / Math.max(1, total)) * 100)}%` }));
    const tools = [];
    if (job.state === 'sending' || job.state === 'queued') {
      tools.push(button('⏹️ עצור', () => act('/publish/stop', { id: job.id }, 'ההפצה נעצרה')));
    } else if (job.pending && !job.doneBy && !job.closed && Date.now() - job.createdAt < 3 * 60 * 60 * 1000) {
      tools.push(button(`▶️ המשך לשאר (${job.pending})`, () => act('/publish/continue', { id: job.id }, 'ממשיך לשאר הקבוצות'), 'primary'));
    }
    if (job.takenPending) tools.push(button(`📢 נ לשאר (${job.takenPending})`, () => takenSheet(job)));
    tools.push(button(icon('more'), () => moreSheet(job), 'more', 'פעולות'));
    const active = job.requesters.filter((r) => !r.dismissed);
    const dismissed = job.requesters.filter((r) => r.dismissed);
    const info = [`נשלחה ל-${job.sent} מתוך ${total}`];
    if (failed) info.push(`${failed} לא קיבלו`);
    if (job.customerPhone) info.push(`לקוח ${job.customerPhone}`);
    if (job.price) info.push(`${job.price} ₪`);
    return h('div', { className: `ride publish-job ${job.state}` },
      h('div', { className: 'publish-head' },
        h('span', { className: `state ${label.cls}` }, label.text),
        h('span', { className: 'muted' }, `${job.listName} · ${ctx.clock(job.createdAt)}`)),
      h('div', { className: 'ride-text clamp' }, ctx.linkText(job.text)),
      bar,
      h('div', { className: 'muted' }, info.join(' · ')),
      h('div', { className: 'actions' }, tools),
      active.length
        ? h('div', { className: 'requesters' }, h('h3', null, `🙋 ביקשו (${active.length})`), active.map((r) => requesterRow(job, r)))
        : !dismissed.length && (job.state === 'done' || job.state === 'sending') ? h('p', { className: 'muted' }, 'עוד אף אחד לא ביקש.') : null,
      dismissed.length ? dismissedList(job, dismissed) : null);
  }

  function listsSection() {
    return h('section', { className: 'section' },
      h('h2', null, 'רשימות הפצה'),
      // הרשימות שבשימוש, ועוד אחת ריקה להוספה (עד 10). שרת ישן בלי "used": כל הרשימות
      shownLists().map((l) => button(
        [h('div', null, h('strong', null, l.used === false ? '➕ רשימה חדשה' : l.name), h('span', null,
          l.groups.length ? `${l.groups.length} קבוצות${l.source === 'whatsapp' ? ' · מסונכרנת מוואטסאפ' : ''}`
            : l.used === false ? `בוואטסאפ: "${l.syncName}"` : 'ריקה')),
        icon('forward')],
        () => openList(l.no), 'field')),
      h('p', { className: 'muted' },
        'אפשר לבנות רשימה גם בוואטסאפ: במסננים שמעל הצ\'אטים לוחצים ➕ > רשימה חדשה, קוראים לה "הפצה" (או "הפצה ב", "הפצה ג" ועד "הפצה י") ומוסיפים קבוצות. הבוט מתעדכן לבד תוך דקה.'),
      h('p', { className: 'muted' }, `עד ${data.limits?.maxGroups || 50} קבוצות ברשימה ועד ${data.limits?.perHour || 6} הפצות בשעה, כדי שוואטסאפ לא יחסום את המספר שלך.`));
  }

  // ---------- תשלום ועמלה (גם מהגדרות) ----------
  const PAY_FIELDS = [
    ['bit', 'ביט', 'מספר טלפון לביט'],
    ['paybox', 'פייבוקס', 'מספר טלפון או קישור לפייבוקס'],
    ['bank', 'העברה בנקאית', 'בנק, סניף, חשבון, שם'],
    ['other', 'אחר', 'לדוגמה: מזומן בנסיעה הבאה'],
  ];

  function feeSummary(s) {
    if (s.feeMode === 'percent') return s.percent ? `${s.percent}% ממחיר הנסיעה` : 'בלי עמלה';
    return s.fee ? `${s.fee} ₪ קבוע לכל נסיעה` : 'בלי עמלה';
  }

  async function paymentSheet() {
    if (!data) await load();
    if (!data) throw new Error(error || 'אין חיבור לשרת');
    const s = data.settings || { feeMode: 'fixed', fee: 0, percent: 0, pay: {}, thanks: '' };
    let mode = s.feeMode || 'fixed';
    const amount = h('input', { type: 'number', inputMode: 'decimal', className: 'number' });
    amount.setAttribute('aria-label', 'סכום העמלה');
    const amountLabel = h('label', { className: 'muted' });
    const example = h('p', { className: 'notice' });
    const drawMode = () => {
      amount.value = mode === 'percent' ? (s.percent || '') : (s.fee || '');
      amount.placeholder = mode === 'percent' ? 'לדוגמה 10' : 'לדוגמה 6';
      amountLabel.textContent = mode === 'percent' ? 'אחוז מהנסיעה (%)' : 'סכום קבוע (₪)';
      drawExample();
    };
    const drawExample = () => {
      const n = Number(amount.value) || 0;
      example.textContent = !n ? 'בלי עמלה: נשלחת רק הודעת תודה.'
        : mode === 'percent' ? `לדוגמה: נסיעה של 50 ₪ → עמלה ${Math.round(50 * n) / 100} ₪. נסיעה של 180 ₪ → ${Math.round(180 * n) / 100} ₪.`
          : `כל נסיעה: ${n} ₪.`;
    };
    amount.oninput = drawExample;
    const modes = h('div');
    const drawModes = () => modes.replaceChildren(segments([['fixed', 'סכום קבוע'], ['percent', 'אחוז מהנסיעה']], mode, (m) => {
      mode = m;
      drawModes();
      drawMode();
      drawPreview();
    }));
    drawModes();
    drawMode();
    const inputs = PAY_FIELDS.map(([key, label, hint]) => {
      const el = h('input', { value: s.pay?.[key] || '', maxLength: 120, placeholder: hint });
      el.setAttribute('aria-label', label);
      return [key, label, el];
    });
    const extra = h('input', { value: s.thanks || '', maxLength: 200, placeholder: 'משפט נוסף להודעה (לא חובה)' });
    extra.setAttribute('aria-label', 'תוספת להודעה');

    // כל ההודעה בנוסח משלך. השדות בסוגריים מתמלאים לבד, ושורה עם שדה ריק לא נשלחת
    let custom = Boolean(s.template);
    const template = h('textarea', { id: 'publish-template', rows: 10, maxLength: 1500, value: s.template || data.defaultTemplate || '' });
    template.setAttribute('aria-label', 'נוסח ההודעה');
    // תצוגה חיה בבועת וואטסאפ, לנסיעה לדוגמה של 180 ₪. מתעדכנת עם כל שינוי בעמלה, בתשלום ובנוסח
    const preview = ctx.wa.bubble('');
    const drawPreview = () => {
      const n = Number(amount.value) || 0;
      const fee = mode === 'percent' ? Math.round(180 * n) / 100 : n;
      const values = {
        'שם': 'יוסי', 'נסיעה': 'שמש ים 180\nרמה ד לגבעת שאול', 'מספר': '4821', 'מחיר': '180 ₪',
        'עמלה': fee ? `${fee} ₪` : '', 'אחוז': mode === 'percent' && n ? `${n}%` : '',
        ...Object.fromEntries(inputs.map(([key, , el]) => [{ bit: 'ביט', paybox: 'פייבוקס', bank: 'העברה', other: 'אחר' }[key], el.value.trim()])),
      };
      let t = template.value;
      if (!t.includes('{מספר}')) {
        const lines = t.split('\n');
        const at = lines.findIndex((l) => l.includes('{נסיעה}'));
        if (at < 0) lines.push('🆔 נסיעה מספר {מספר}');
        else lines.splice(at + 1, 0, '🆔 נסיעה מספר {מספר}');
        t = lines.join('\n');
      }
      preview.set(ctx.wa.fill(t, values, { strict: true }));
    };
    template.oninput = () => { custom = true; drawPreview(); };
    const FIELD_LABEL = { 'שם': '👤 שם הנהג', 'נסיעה': '🚕 הנסיעה', 'מספר': '🔢 מספר', 'מחיר': '💵 מחיר', 'עמלה': '💰 עמלה', 'אחוז': '% אחוז', 'ביט': 'ביט', 'פייבוקס': 'פייבוקס', 'העברה': '🏦 העברה', 'אחר': 'אחר' };
    const insert = (field) => {
      ctx.wa.insertLine(template, `{${field}}`);
      custom = true;
      drawPreview();
    };
    const fields = h('div', { className: 'chips wa-chips' },
      (data.templateFields || []).map((f) => button(FIELD_LABEL[f] || `{${f}}`, () => insert(f), 'chip')),
      button('𝗕 מודגש', () => { ctx.wa.wrapSelection(template, '*'); custom = true; drawPreview(); }, 'chip'));
    const resetTemplate = button('↩️ חזרה להודעה המוכנה', () => {
      template.value = data.defaultTemplate || '';
      custom = false;
      drawPreview();
      toast('ההודעה המוכנה תישלח');
    }, 'link');
    amount.addEventListener('input', drawPreview);
    for (const [, , el] of inputs) el.addEventListener('input', drawPreview);

    drawPreview();
    sheet(
      h('h2', null, 'תשלום ועמלה'),
      h('p', { className: 'muted' }, 'אחרי שנהג ביצע נסיעה שנתת לו, הוא מקבל ממך הודעת תודה עם הסכום ואיך לשלם.'),
      h('h3', null, 'עמלה'),
      modes, amountLabel, amount, example,
      h('h3', null, 'אמצעי תשלום'),
      h('p', { className: 'muted' }, 'רק מה שתמלא יופיע בהודעה.'),
      inputs.map(([, label, el]) => [h('label', { className: 'muted' }, label), el]),
      h('h3', null, 'תוספת להודעה'),
      extra,
      h('h3', null, 'נוסח ההודעה'),
      h('p', { className: 'muted' }, 'כתוב את ההודעה בדיוק כמו שתרצה. הכפתורים מכניסים פרטים שמתמלאים לבד בכל נסיעה. שורה עם פרט ריק (למשל פייבוקס שלא מילאת) לא נשלחת.'),
      h('p', { className: 'wa-caption' }, '👁️ כך זה ייראה בוואטסאפ (נסיעה של 180 ₪)'),
      preview,
      template,
      fields,
      resetTemplate,
      button('שמור', async () => {
        const n = Number(amount.value) || 0;
        const pay = Object.fromEntries(inputs.map(([key, , el]) => [key, el.value]));
        // ההודעה המוכנה נשמרת כריקה, כדי שתתעדכן לבד כשמשנים עמלה או אמצעי תשלום
        const text = custom && template.value.trim() !== (data.defaultTemplate || '').trim() ? template.value : '';
        const result = await api('POST', '/publish/settings', mode === 'percent'
          ? { feeMode: 'percent', percent: n, pay, thanks: extra.value, template: text }
          : { feeMode: 'fixed', fee: n, pay, thanks: extra.value, template: text });
        data.settings = result.settings;
        data.thanksPreview = result.thanksPreview;
        data.defaultTemplate = result.defaultTemplate || data.defaultTemplate;
        closeSheet();
        toast('נשמר');
        await load();
      }, 'primary wide'),
      button('ביטול', closeSheet, 'wide'));
  }

  // ---------- מעקב עמלות: מי שילם ומי לא, תזכורת עדינה, סיכום חודשי ----------
  const MONTHS = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
  const monthName = (m) => {
    const [y, mo] = String(m || '').split('-').map(Number);
    return MONTHS[mo - 1] ? `${MONTHS[mo - 1]} ${y}` : '';
  };
  const shekel = (n) => `${Math.round((Number(n) || 0) * 100) / 100} ₪`;
  const feeAgo = (days) => (days <= 0 ? 'היום' : days === 1 ? 'אתמול' : `לפני ${days} ימים`);

  function feesSection() {
    const f = data.fees;
    if (!f) return null;
    const m = f.month || {};
    const line = m.count ? `${monthName(m.month)}: ${shekel(m.total)} מ-${m.count} נסיעות` : 'עוד אין עמלות החודש';
    const owe = f.unpaidCount ? `⏳ ${f.unpaidCount} לא שילמו · ${shekel(f.unpaidSum)}` : '✅ כולם שילמו';
    return h('section', { className: 'section' },
      h('h2', null, '💰 עמלות וחובות'),
      button([h('div', null, h('strong', null, line), h('span', null, owe)), icon('forward')], feesSheet, 'field'));
  }

  function monthBox(m, title) {
    if (!m) return null;
    const p = m.publish || {};
    return h('div', { className: 'notice' },
      h('strong', null, title || monthName(m.month)),
      m.count
        ? h('div', null, `💰 הרווחת ${shekel(m.total)} מ-${m.count} נסיעות`)
        : h('div', null, 'לא היו עמלות'),
      m.count ? h('div', null, `✅ שולם ${shekel(m.paidSum)}${m.unpaidCount ? ` · ⏳ לא שולם ${shekel(m.unpaidSum)}` : ''}`) : null,
      p.published ? h('div', { className: 'muted' }, `📣 ${p.published} הפצות · 🙋 ${p.requesters} בקשות · ✅ ${p.done} בוצעו`) : null,
      m.top?.length > 1 ? h('div', { className: 'muted' }, `🏆 ${m.top.slice(0, 3).map((t) => `${t.name} (${t.count})`).join(' · ')}`) : null);
  }

  const PAID_METHODS = [['bit', 'ביט'], ['paybox', 'פייבוקס'], ['cash', 'מזומן'], ['bank', 'העברה']];
  const methodLabel = (m) => (PAID_METHODS.find(([k]) => k === m) || [])[1] || '';

  async function feesSheet() {
    const box = h('div');
    // h() משטח מערכים ומדלג על null, replaceChildren לא
    const fill = (...items) => box.replaceChildren(h('div', null, items));
    let [{ fees }, { debtors }] = await Promise.all([api('GET', '/publish/fees'), api('GET', '/publish/debtors')]);
    let view = 'people'; // people = לפי נהג | rides = לפי נסיעה | person = נהג אחד
    let person = null;
    const run = async (path, body, message) => {
      const out = await api('POST', path, body);
      fees = out.fees || fees;
      if (out.debtor) person = out.debtor;
      if (message) toast(typeof message === 'function' ? message(out) : message);
      [{ fees }, { debtors }] = await Promise.all([api('GET', '/publish/fees'), api('GET', '/publish/debtors')]);
      if (person) person = (await api('POST', '/publish/debtor', { key: person.key })).debtor;
      draw();
      load();
    };
    const openPerson = async (key) => {
      person = (await api('POST', '/publish/debtor', { key })).debtor;
      view = 'person';
      draw();
    };
    // סגירת חוב: איך שילם (לא חובה)
    const settleIn = (p) => {
      let method = '';
      const pick = h('div');
      const drawPick = () => pick.replaceChildren(segments([['', 'לא משנה'], ...PAID_METHODS], method, (m) => { method = m; drawPick(); }));
      drawPick();
      fill(
        h('h2', null, `לסגור את החוב של ${p.name}?`),
        h('p', { className: 'notice' }, `${shekel(p.unpaidSum)} על ${p.unpaidCount} נסיעות יסומנו כשולמו. לא נשלחת לו שום הודעה.`),
        h('label', { className: 'muted' }, 'איך שילם?'),
        pick,
        button('✅ כן, החוב נסגר', () => run('/publish/debtor/settle', { key: p.key, method }, `החוב של ${p.name} נסגר`), 'primary wide'),
        button('ביטול', () => draw(), 'wide'));
    };
    const personRow = (p) => h('div', { className: `requester ${p.unpaidCount ? 'new' : 'done'}` },
      h('div', { className: 'requester-head' },
        h('strong', null, p.name),
        h('span', { className: `req-state ${p.unpaidCount ? '' : 'done'}` }, p.unpaidCount ? `חייב ${shekel(p.unpaidSum)}` : '✅ סגר הכול')),
      h('div', { className: 'muted' }, [p.phone ? local(p.phone) : '',
        p.unpaidCount ? `${p.unpaidCount} נסיעות · הכי ישנה ${feeAgo(p.oldestDays)}` : `שילם ${shekel(p.paidSum)}`,
        p.remindedAt && p.unpaidCount ? '🔔 הוזכר' : ''].filter(Boolean).join(' · ')),
      p.receiptAt ? h('div', { className: 'notice' }, `📸 שלח לך תמונה ${ctx.clock(p.receiptAt)}. אולי אישור העברה`) : null,
      h('div', { className: 'actions' },
        p.unpaidCount ? button(`✅ סגור חוב`, () => settleIn(p), 'primary') : null,
        p.unpaidCount && p.canRemind && p.canContact ? button('🔔 תזכורת', () => run('/publish/debtor/remind', { key: p.key }, `נשלחה תזכורת ל${p.name}`)) : null,
        button('📋 פרטים', () => openPerson(p.key)),
        p.phone ? button(icon('phone'), () => native.dial(local(p.phone)), 'more', `חייג ל${p.name}`) : null));
    const personPage = () => {
      const p = person;
      const line = (f) => h('div', { className: `requester ${f.paid || f.waived ? 'done' : 'new'}` },
        h('div', { className: 'requester-head' },
          h('strong', null, f.route || 'נסיעה'),
          h('span', { className: `req-state ${f.paid ? 'done' : ''}` },
            `${shekel(f.amount)} · ${f.waived ? '🎁 ויתרת' : f.paid ? `✅ שולם${f.method ? ` ב${methodLabel(f.method)}` : ''}` : '⏳ פתוח'}`)),
        h('div', { className: 'muted' }, [`נסיעה ${f.jobId}`, feeAgo(f.days)].join(' · ')),
        h('div', { className: 'actions' },
          !f.paid && !f.waived ? button('✅ שילם', () => run('/publish/fees/paid', { key: f.key }, 'סומן ששילם'), 'primary') : null,
          f.paid ? button('↩️ לא שילם', () => run('/publish/fees/paid', { key: f.key, paid: false }, 'הסימון בוטל')) : null,
          !f.waived && !f.paid ? button('🎁 ויתור', () => run('/publish/fees/waive', { key: f.key }, 'ויתרת על העמלה')) : null,
          f.waived ? button('↩️ בטל ויתור', () => run('/publish/fees/waive', { key: f.key, on: false }, 'העמלה חזרה לחוב')) : null));
      return [
        button([icon('back'), h('span', null, 'כל הנהגים')], () => { view = 'people'; person = null; draw(); }, 'link'),
        h('h2', null, `👤 ${p.name}`),
        h('div', { className: 'notice' },
          h('strong', null, p.unpaidCount ? `חייב ${shekel(p.unpaidSum)} על ${p.unpaidCount} נסיעות` : '✅ אין חוב פתוח'),
          h('div', null, `שילם עד היום ${shekel(p.paidSum)} (${p.paidCount})${p.waivedCount ? ` · 🎁 ויתרת על ${p.waivedCount}` : ''}`),
          p.phone ? h('div', { className: 'muted' }, local(p.phone)) : null),
        h('div', { className: 'actions' },
          p.unpaidCount ? button('✅ סגור את כל החוב', () => settleIn(p), 'primary') : null,
          p.unpaidCount && p.canRemind && p.canContact ? button('🔔 תזכורת על כל החוב', () => run('/publish/debtor/remind', { key: p.key }, `נשלחה תזכורת ל${p.name}`)) : null,
          p.phone ? button(icon('phone'), () => native.dial(local(p.phone)), 'more', `חייג ל${p.name}`) : null),
        h('h3', null, 'כל הנסיעות שלו'),
        p.fees.map(line),
      ];
    };
    const peoplePage = () => [
      debtors.owing.length
        ? [h('h3', null, `⏳ ${debtors.owingCount} חייבים לך · ${shekel(debtors.owingSum)}`), debtors.owing.map(personRow)]
        : h('p', { className: 'notice' }, debtors.clear.length ? '✅ אף אחד לא חייב לך 👏' : 'עוד אין עמלות. כל "תודה ועמלה" אחרי "ביצע" נרשמת כאן.'),
      debtors.clear.length ? h('details', null, h('summary', null, `✅ סגרו הכול (${debtors.clear.length})`), debtors.clear.map(personRow)) : null,
    ];
    const feeRow = (e) => h('div', { className: `requester ${e.paid ? 'done' : 'new'}` },
      h('div', { className: 'requester-head' },
        h('strong', null, e.name),
        h('span', { className: `req-state ${e.paid ? 'done' : ''}` }, `${shekel(e.amount)}${e.paid ? ' · שילם' : ''}`)),
      h('div', { className: 'muted' }, [e.route, `נסיעה ${e.jobId}`, feeAgo(e.days),
        e.reminders ? `🔔 ${e.reminders === 1 ? 'הוזכר' : `הוזכר ${e.reminders} פעמים`}` : ''].filter(Boolean).join(' · ')),
      !e.paid && e.receiptAt ? h('div', { className: 'notice' }, `📸 שלח לך תמונה ${ctx.clock(e.receiptAt)}. אולי אישור העברה, בדוק בצ'אט איתו`) : null,
      h('div', { className: 'actions' },
        e.paid
          ? button('↩️ לא שילם', () => run('/publish/fees/paid', { key: e.key, paid: false }, 'הסימון בוטל'))
          : [
            button('✅ שילם', () => run('/publish/fees/paid', { key: e.key }, `${e.name} שילם`), 'primary'),
            e.canRemind
              ? button('🔔 תזכורת', () => run('/publish/fees/remind', { key: e.key }, `נשלחה תזכורת ל${e.name}`))
              : h('span', { className: 'muted' }, e.reminders ? 'הוזכר לאחרונה' : 'תזכורת אפשר אחרי 12 שעות'),
          ],
        e.phone ? button(icon('phone'), () => native.dial(local(e.phone)), 'more', `חייג ל${e.name}`) : null));
    const draw = () => {
      if (view === 'person' && person) {
        fill(personPage(), button('סגור', closeSheet, 'link wide'));
        return;
      }
      const remindable = fees.unpaid.filter((e) => e.canRemind).length;
      const tabs = segments([['people', '👤 לפי נהג'], ['rides', '🚕 לפי נסיעה']], view, (v) => { view = v; draw(); });
      if (view === 'people') {
        fill(
          h('h2', null, '💰 עמלות וחובות'),
          monthBox(fees.month, `החודש · ${monthName(fees.month?.month)}`),
          tabs,
          remindable ? button(`🔔 תזכורת עדינה לכל החייבים`, () => confirmSheetIn(
            'לשלוח תזכורת לכל החייבים?',
            'הודעה אחת קצרה ונעימה לכל נהג, עם כל הנסיעות שלו, סך הכול ואמצעי התשלום. מי שקיבל תזכורת ב-12 השעות האחרונות מדולג.',
            () => run('/publish/fees/remind-all', {}, (out) => (out.sent ? `נשלח ל-${out.sent}` : 'אין למי לשלוח עכשיו')))) : null,
          peoplePage(),
          autoPart(),
          fees.previous?.count ? monthBox(fees.previous) : null,
          button('סגור', closeSheet, 'link wide'));
        return;
      }
      fill(
        h('h2', null, '💰 עמלות וחובות'),
        monthBox(fees.month, `החודש · ${monthName(fees.month?.month)}`),
        tabs,
        fees.unpaid.length
          ? h('div', null,
            h('h3', null, `⏳ לא שילמו (${fees.unpaidCount}) · ${shekel(fees.unpaidSum)}`),
            remindable ? button(`🔔 תזכורת עדינה לכולם (${remindable})`, () => confirmSheetIn(
              `לשלוח תזכורת ל-${remindable} נהגים?`,
              'הודעה קצרה ונעימה מהוואטסאפ שלך, עם הסכום ואמצעי התשלום. מי שקיבל תזכורת ב-12 השעות האחרונות מדולג.',
              () => run('/publish/fees/remind-all', {}, (out) => (out.sent ? `נשלח ל-${out.sent}` : 'אין למי לשלוח עכשיו')))) : null,
            fees.unpaid.map(feeRow))
          : h('p', { className: 'notice' }, fees.paid.length ? '✅ כולם שילמו 👏' : 'עוד אין עמלות. כל "תודה ועמלה" אחרי "ביצע" נרשמת כאן.'),
        fees.paid.length ? h('details', null, h('summary', null, `✅ שילמו לאחרונה (${fees.paid.length})`), fees.paid.map(feeRow)) : null,
        autoPart(),
        fees.previous?.count ? monthBox(fees.previous) : null,
        button('סגור', closeSheet, 'link wide'));
    };
    const autoPart = () => [
      h('h3', null, '⏰ תזכורת אוטומטית'),
      h('p', { className: 'muted' }, 'מי שלא שילם כמה ימים אחרי הודעת התודה יקבל ממך תזכורת עדינה אחת, בבוקר. מי שכבר הזכרת לו בעצמך לא יקבל.'),
      segments([[0, 'כבוי'], [2, 'יומיים'], [3, '3 ימים'], [7, 'שבוע']], fees.remindDays || 0,
        (days) => run('/publish/fees/auto', { days }, days ? 'התזכורת האוטומטית פועלת' : 'התזכורת האוטומטית כבויה')),
      h('p', { className: 'muted' }, 'גם בבוט: "חובות", "עמלות", "סיכום עמלות". ב-1 לכל חודש מגיע סיכום של החודש שעבר.'),
    ];
    // אישור בתוך המסך (בלי לסגור אותו)
    const confirmSheetIn = (title, note, action) => {
      fill(h('h2', null, title), h('p', { className: 'muted' }, note),
        button('כן, לשלוח', action, 'primary wide'),
        button('ביטול', () => draw(), 'wide'));
    };
    draw();
    sheet(box);
  }

  function settingsSection() {
    const s = data.settings || { pay: {} };
    const ways = PAY_FIELDS.filter(([key]) => s.pay?.[key]).map(([, label]) => label).join(', ');
    return h('section', { className: 'section' },
      h('h2', null, 'תשלום ועמלה'),
      h('p', { className: 'muted' }, 'אחרי "ביצע", כפתור אחד שולח לו מהוואטסאפ שלך הודעת תודה עם העמלה ואיך לשלם.'),
      button([h('div', null, h('strong', null, feeSummary(s)), h('span', null, ways || 'אין אמצעי תשלום')), icon('edit')], paymentSheet, 'field'),
      h('details', null, h('summary', null, '👁️ איך ההודעה נראית בוואטסאפ (נסיעה של 180 ₪)'), ctx.wa.bubble(data.thanksPreview || '')));
  }

  function mainScreen() {
    if (error && !data) return [h('p', { className: 'banner' }, error), button('נסה שוב', load, 'wide')];
    if (!data) return [h('p', { className: 'muted' }, 'טוען...')];
    return [
      data.connected ? null : h('p', { className: 'banner' }, window.createWaLink ? 'הוואטסאפ שלך לא מחובר, ולכן אי אפשר להפיץ. חבר אותו ב"הגדרות" > "חיבור הוואטסאפ".' : 'הוואטסאפ שלך לא מחובר, ולכן אי אפשר להפיץ. חבר אותו דרך הבוט ("חבר אותי").'),
      data.jobs.length ? h('section', { className: 'section' }, h('h2', null, 'ההפצות שלי'), data.jobs.slice(0, 8).map(jobCard)) : null,
      composer(),
      listsSection(),
      speedSection(),
      historySection(),
      feesSection(),
      settingsSection(),
    ];
  }

  // ---------- עריכת רשימה ----------

  async function openList(no) {
    page = { list: no };
    filter = '';
    ctx.render();
    // תמיד טוענים מחדש (השרת שומר דקה), כדי שקבוצה חדשה או רשימה חלקית לא יישארו עד שסוגרים את האפליקציה
    try {
      groups = (await api('GET', '/groups')).groups;
      groupsError = '';
    } catch (err) {
      if (!groups) groupsError = err.message;
    }
    ctx.refreshTab('publish');
  }

  // ---------- סדר הקבוצות ברשימה: העליונה מקבלת ראשונה ----------
  const listOf = (no) => data.lists.find((l) => l.no === no);
  const blockedSet = () => new Set(data.blockedGroups || []);
  // באילו רשימות אחרות הקבוצה נמצאת
  const otherLists = (id, no) => data.lists.filter((l) => l.no !== no && l.groups.some((g) => g.id === id)).map((l) => l.name);

  async function moveTo(list, g, to, message) {
    await act('/publish/list/move', { no: list.no, id: g.id, to }, message);
  }

  function askPosition(list, g) {
    const input = h('input', { id: 'publish-position', type: 'number', inputMode: 'numeric', min: 1, max: list.groups.length, placeholder: `1 עד ${list.groups.length}` });
    input.setAttribute('aria-label', 'מקום חדש');
    sheet(
      h('h2', null, `לאיזה מקום להעביר את "${g.name}"?`),
      input,
      button('העבר', async () => {
        const n = Number(input.value);
        if (!Number.isInteger(n) || n < 1 || n > list.groups.length) throw new Error(`הקלד מספר בין 1 ל-${list.groups.length}`);
        await moveTo(list, g, n, `הוזזה למקום ${n}`);
        closeSheet();
      }, 'primary wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  function chooseList(list, g) {
    const targets = data.lists.filter((l) => l.no !== list.no && (l.used !== false || !data.lists.some((x) => x.used === false && x.no < l.no)));
    sheet(
      h('h2', null, `להעביר את "${g.name}" לרשימה:`),
      targets.map((l) => button(`${l.used === false ? '➕ רשימה חדשה' : l.name} · ${l.groups.length} קבוצות`, async () => {
        await act('/publish/list/transfer', { no: list.no, id: g.id, toNo: l.no }, `עברה ל"${l.name}"`);
        closeSheet();
      }, 'wide')),
      button('ביטול', closeSheet, 'link wide'));
  }

  function groupSheet(list, g, i) {
    const blocked = blockedSet().has(g.id);
    const others = otherLists(g.id, list.no);
    const last = list.groups.length;
    const run = (fn) => async () => {
      await fn();
      closeSheet();
    };
    sheet(
      h('h2', null, g.name),
      h('p', { className: 'muted' }, `מקום ${i + 1} מתוך ${last} · ${list.name}`),
      h('p', { className: 'muted' }, others.length ? `נמצאת גם ב: ${others.join(', ')}` : 'נמצאת רק ברשימה הזו'),
      i > 0 ? button('⬆️ להעביר למקום הראשון', run(() => moveTo(list, g, 'first', 'עכשיו היא מקבלת ראשונה')), 'wide') : null,
      last > 2 ? button('#️⃣ להעביר למקום מסוים', () => askPosition(list, g), 'wide') : null,
      i < last - 1 ? button('⬇️ להעביר לסוף הרשימה', run(() => moveTo(list, g, 'last', 'הועברה לסוף')), 'wide') : null,
      button('⇄ להעביר לרשימה אחרת', () => chooseList(list, g), 'wide'),
      button(blocked ? '✅ לקבל ממנה נסיעות שוב' : '🚫 לחסום: לא לקבל ממנה נסיעות', run(async () => {
        await act('/publish/block', { id: g.id, blocked: !blocked }, blocked ? 'מקבלים ממנה נסיעות שוב' : '🚫 לא מקבלים ממנה נסיעות. הפרסום אליה ממשיך');
        ctx.load();
      }), blocked ? 'wide' : 'danger wide'),
      button('🗑️ להסיר מהרשימה', run(() => act('/publish/list/remove', { no: list.no, id: g.id }, 'הוסרה מהרשימה')), 'danger wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  // בחירת קבוצות לרשימה: אותו בורר כמו "קבוצות" בהגדרות (מתג לכל קבוצה). דולק = ברשימה.
  // שומרים פעם אחת: קבוצות שהודלקו נכנסות בסוף, וכיבוי מוציא מהרשימה. הסדר של מה שנשאר לא משתנה
  function groupsSheet(list) {
    if (!groups) throw new Error('הקבוצות עוד נטענות. נסה שוב בעוד רגע.');
    const max = data.limits?.maxGroups || 50;
    const inList = new Set(list.groups.map((g) => g.id));
    let hideUsed = false;
    const count = h('p', { className: 'notice pick-count' });
    const go = button('', async () => {
      const kept = list.groups.filter((g) => inList.has(g.id));
      const added = groups.filter((g) => inList.has(g.id) && !list.groups.some((x) => x.id === g.id)).map((g) => ({ id: g.id, name: g.name }));
      const removed = list.groups.length - kept.length;
      if (!added.length && !removed) {
        closeSheet();
        return;
      }
      if (kept.length + added.length > max) throw new Error(`אפשר עד ${max} קבוצות ברשימה`);
      await act('/publish/list', { no: list.no, groups: [...kept, ...added] },
        [added.length ? `נוספו ${added.length}` : '', removed ? `הוסרו ${removed}` : ''].filter(Boolean).join(', '));
      closeSheet();
    }, 'primary wide sticky');
    const label = () => {
      count.textContent = `${inList.size} מתוך ${max} קבוצות ברשימה`;
      go.textContent = `שמור (${inList.size} קבוצות)`;
    };
    const picker = ctx.groupPicker({
      groups,
      isOn: (g) => inList.has(g.id),
      note: (g) => {
        const others = otherLists(g.id, list.no);
        return [g.locked ? '🔇 רק מנהלים שולחים בה, ההפצה לא תגיע' : '', blockedSet().has(g.id) ? '🚫 חסומה לקבלת נסיעות' : '', others.length ? `גם ב: ${others.join(', ')}` : ''].filter(Boolean).join(' · ');
      },
      hide: (g) => hideUsed && !inList.has(g.id) && otherLists(g.id, list.no).length > 0,
      onToggle: (g) => {
        if (inList.has(g.id)) inList.delete(g.id);
        else {
          if (inList.size >= max) throw new Error(`אפשר עד ${max} קבוצות ברשימה`);
          inList.add(g.id);
        }
        label();
      },
      empty: 'אין קבוצה בשם הזה',
    });
    const hide = toggle(false, () => {
      hideUsed = !hideUsed;
      hide.classList.toggle('on', hideUsed);
      hide.setAttribute('aria-checked', String(hideUsed));
      picker.redraw();
    }, 'להסתיר קבוצות שכבר ברשימה אחרת');
    label();
    sheet(
      h('h2', null, `קבוצות ב"${list.name}"`),
      h('p', { className: 'muted' }, 'מתג דולק = הקבוצה ברשימה. חדשות נכנסות בסוף, ואת הסדר משנים בגרירה.'),
      h('p', { className: 'notice' }, `👥 ${groups.length} קבוצות בוואטסאפ שלך${groups.some((g) => g.locked) ? ` · 🔇 ${groups.filter((g) => g.locked).length} שרק מנהלים שולחים בהן` : ''}`),
      count,
      picker.search,
      h('div', { className: 'item' }, h('div', null, 'להסתיר קבוצות שכבר ברשימה אחרת'), hide),
      picker.list,
      go,
      button('ביטול', closeSheet, 'link wide'));
  }

  // גרירה לסידור: לחיצה ארוכה על קבוצה (או גרירה מהידית ⠿) ומזיזים למעלה או למטה
  let suppressClick = false;
  function attachDrag(box, list, items) {
    let drag = null;
    const clear = () => {
      if (!drag) return;
      clearTimeout(drag.timer);
      drag.it.el.classList.remove('dragging');
      drag.it.el.style.transform = '';
      for (const o of items) o.el.classList.remove('drop-target');
      box.classList.remove('reordering');
      drag = null;
    };
    const begin = (it, y, now) => {
      clear();
      drag = { it, startY: y, active: false, target: it.i, timer: null };
      const go = () => {
        if (!drag) return;
        drag.active = true;
        it.el.classList.add('dragging');
        box.classList.add('reordering');
        if (navigator.vibrate) navigator.vibrate(25);
      };
      if (now) go();
      else drag.timer = setTimeout(go, 450);
    };
    const move = (y, event) => {
      if (!drag) return;
      if (!drag.active) {
        // תזוזה לפני הלחיצה הארוכה = גלילה רגילה
        if (Math.abs(y - drag.startY) > 10) clear();
        return;
      }
      event.preventDefault();
      drag.it.el.style.transform = `translateY(${y - drag.startY}px)`;
      const others = items.filter((o) => o !== drag.it);
      let target = 0;
      for (const o of others) {
        const r = o.el.getBoundingClientRect();
        if (y > r.top + r.height / 2) target++;
      }
      drag.target = target;
      for (const o of items) o.el.classList.remove('drop-target');
      if (others[target]) others[target].el.classList.add('drop-target');
    };
    const end = async () => {
      if (!drag) return;
      const d = drag;
      clear();
      if (!d.active) return;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 450);
      if (d.target !== d.it.i) await moveTo(list, d.it.g, d.target + 1, `הוזזה למקום ${d.target + 1}`).catch((err) => toast(err.message));
    };
    for (const it of items) {
      it.el.addEventListener('touchstart', (e) => begin(it, e.touches[0].clientY, Boolean(e.target.closest('.grip'))), { passive: true });
      it.el.addEventListener('touchmove', (e) => move(e.touches[0].clientY, e), { passive: false });
      it.el.addEventListener('touchend', end);
      it.el.addEventListener('touchcancel', clear);
      it.el.addEventListener('contextmenu', (e) => e.preventDefault());
      it.el.addEventListener('click', (e) => {
        if (!suppressClick) return;
        e.stopPropagation();
        e.preventDefault();
      }, true);
    }
  }

  function listScreen() {
    const list = listOf(page.list);
    const max = data.limits?.maxGroups || 50;
    const blocked = blockedSet();
    // שם משלך לרשימה, מוצג באפליקציה ובבוט. הסנכרון מוואטסאפ ממשיך לפי השם הרגיל
    const title = h('input', { id: 'publish-list-title', maxLength: 24, value: list.name === list.syncName ? '' : list.name, placeholder: `שם לרשימה (עכשיו: ${list.syncName})` });
    title.setAttribute('aria-label', 'שם הרשימה');
    const titleBox = h('div', { className: 'list-title' },
      h('label', { className: 'muted', htmlFor: 'publish-list-title' }, 'שם הרשימה'),
      title,
      button('שמור שם', async () => {
        await api('POST', '/publish/list-title', { no: list.no, title: title.value.trim() });
        await load();
        toast('השם נשמר');
      }, 'chip'),
      h('p', { className: 'muted' }, `בוואטסאפ הרשימה נשארת בשם "${list.syncName}".`));
    const rows = h('div', { className: 'group-order' });
    const draw = () => {
      const shown = list.groups.map((g, i) => [g, i]).filter(([g]) => !filter || window.nameMatches(g.name, filter));
      const items = shown.map(([g, i]) => {
        const grip = h('span', { className: 'grip' }, '⠿');
        grip.setAttribute('aria-hidden', 'true');
        const el = h('div', { className: `order-row${blocked.has(g.id) ? ' blocked' : ''}` },
          filter ? null : grip,
          button([
            h('span', { className: 'pos' }, String(i + 1)),
            h('div', null,
              h('strong', null, g.name),
              h('span', { className: 'muted' }, blocked.has(g.id) ? `מקום ${i + 1} · 🚫 חסומה לקבלת נסיעות` : i === 0 ? 'מקום 1 · מקבלת ראשונה' : `מקום ${i + 1}`)),
          ], () => groupSheet(list, g, i), 'order-main', `${g.name}, מקום ${i + 1}, פעולות`),
          i > 0 ? button('▲', () => moveTo(list, g, i), 'round small', 'למעלה') : h('span', { className: 'round-gap' }),
          i < list.groups.length - 1 ? button('▼', () => moveTo(list, g, i + 2), 'round small', 'למטה') : h('span', { className: 'round-gap' }));
        return { el, g, i };
      });
      rows.replaceChildren(...(items.length ? items.map((it) => it.el)
        : [h('p', { className: 'muted' }, list.groups.length ? 'אין קבוצה בשם הזה' : 'הרשימה ריקה. לחצו "בחירת קבוצות".')]));
      // גרירה רק כשרואים את כל הרשימה (בלי חיפוש)
      if (!filter && items.length > 1) attachDrag(rows, list, items);
    };
    const search = h('input', { id: 'publish-group-filter', placeholder: 'חיפוש ברשימה...', value: filter, autocomplete: 'off' });
    search.setAttribute('aria-label', 'חיפוש ברשימה');
    search.oninput = () => { filter = search.value; draw(); };
    draw();
    return [
      h('div', { className: 'list-hero' },
        h('strong', null, String(list.groups.length)),
        h('span', null, `קבוצות ברשימה · עד ${max}`),
        list.groups[0] ? h('p', null, `ראשונה בתור: ${list.groups[0].name}`) : null),
      list.source === 'whatsapp'
        ? h('p', { className: 'notice' }, 'הרשימה מסונכרנת מוואטסאפ. אם תשנה אותה שם, היא תתעדכן לפי וואטסאפ.')
        : null,
      groupsError ? h('p', { className: 'banner' }, groupsError) : null,
      list.groups.length > 6 ? search : null,
      h('p', { className: 'muted' }, 'הקבוצה העליונה מקבלת ראשונה. המספר = המקום בתור. לחיצה ארוכה וגרירה (או ⠿) לסידור, ▲▼ צעד אחד, לחיצה על קבוצה לעוד פעולות.'),
      rows,
      titleBox,
      button('➕ בחירת קבוצות', () => groupsSheet(list), 'primary wide sticky'),
    ];
  }

  // ---------- מהירות והיסטוריה (במסך הראשי) ----------
  // window.confirm לא עובד בתוך האפליקציה (תמיד "ביטול"), ולכן אישור בחלון של האפליקציה
  async function setSpeed(id) {
    const speeds = data.speeds || [];
    const chosen = speeds.find((s) => s.id === id);
    if (!chosen) return;
    const result = await api('POST', '/publish/settings', { speed: id });
    data.settings = result.settings || { ...(data.settings || {}), speed: id };
    toast(`⚡ מהירות: ${chosen.label}`);
    await load();
  }

  function speedSection() {
    const speeds = data.speeds || [];
    if (!speeds.length) return null;
    const current = data.settings?.speed || 'normal';
    const info = speeds.find((s) => s.id === current);
    return h('section', { className: 'section' },
      h('h2', null, '⚡ מהירות הפצה'),
      segments(speeds.map((s) => [s.id, s.label]), current, async (id) => {
        if (id === current) return;
        const chosen = speeds.find((s) => s.id === id);
        if (id === 'normal') {
          await setSpeed(id);
          return;
        }
        sheet(
          h('h2', null, `⚡ לעבור למהירות "${chosen.label}"?`),
          h('p', { className: 'warn' }, chosen.note),
          h('p', { className: 'muted' }, 'מהירות גבוהה מגדילה את הסיכון שוואטסאפ יחסום את המספר שלך. אפשר לחזור ל"רגיל" בכל רגע.'),
          button(`כן, ${chosen.label}`, async () => {
            await setSpeed(id);
            closeSheet();
          }, 'primary wide'),
          button('ביטול', closeSheet, 'link wide'));
      }),
      info ? h('p', { className: current === 'normal' ? 'muted' : 'warn' }, info.note) : null);
  }

  function historySection() {
    const items = (data.history || []).slice(0, 8);
    if (!items.length) return null;
    return h('section', { className: 'section' },
      h('h2', null, '🕓 שינויים ברשימות'),
      h('p', { className: 'muted' }, 'כל שינוי נשמר. אפשר להחזיר.'),
      items.map((x) => h('div', { className: `item${x.undone ? ' undone' : ''}` },
        h('div', null, x.text, h('p', { className: 'muted' }, ago(x.at))),
        x.undone
          ? h('span', { className: 'ok' }, '↩ הוחזר')
          : button('החזרה', () => act('/publish/undo', { id: x.id }, 'הוחזר'), 'chip'))));
  }

  function ago(at) {
    const min = Math.round((Date.now() - at) / 60000);
    if (min < 1) return 'עכשיו';
    if (min < 60) return min === 1 ? 'לפני דקה' : `לפני ${min} דק'`;
    const hours = Math.round(min / 60);
    if (hours < 24) return hours === 1 ? 'לפני שעה' : `לפני ${hours} שעות`;
    return new Date(at).toLocaleDateString('he-IL');
  }

  return {
    // הפצה בשליחה או מהחצי שעה האחרונה: ההתראות ברקע נשארות דלוקות
    active: () => sending() || recent(),
    screen: () => (page ? listScreen() : mainScreen()),
    load,
    page: () => (page ? `list${page.list}` : ''),
    title: () => (page ? data?.lists.find((l) => l.no === page.list)?.name || 'רשימה' : 'הפצה'),
    back() {
      if (!page) return false;
      page = null;
      ctx.render();
      return true;
    },
    // מסך ההגדרות פותח את אותו חלון
    paymentSheet,
    // מהתראה על מבקש: לפתוח את הלשונית
    open() {
      page = null;
      load();
    },
  };
};

// מסכי ההגדרות. סינון נשמר בשרת, העדפות הטלפון נשמרות בטלפון.
window.createSettings = function createSettings(ctx) {
  'use strict';

  const { h, icon, button, toggle, segments, toast, sheet, closeSheet, native, api, local } = ctx;
  const TITLES = {
    filters: 'נסיעות וסינון', groups: 'קבוצות', claim: 'בקשת נסיעה', location: 'מיקום ומרחק',
    speech: 'הקראה קולית', alerts: 'התראות', display: 'תצוגה', help: 'מדריכים', telegram: 'טלגרם', colors: 'צבעים', chatMute: 'התראות מצ\'אטים', chatHide: 'צ\'אטים מוסתרים',
    tgGroups: 'קבוצות וערוצים בטלגרם', report: 'דיווח על תקלה', replies: 'תשובות מוכנות בצ\'אט', tgKeys: 'כפתורי תשובה לבוט טלגרם',
    subscription: 'מנוי ותשלום', week: 'השבוע שלי', style: 'נוסח ההודעות', support: 'פנייה למנהל / דיווח על תקלה',
    whatsapp: 'חיבור הוואטסאפ',
  };
  // לא קיים בגרסת החנות, ולא מול שרת ישן
  const waLink = window.createWaLink ? window.createWaLink(ctx) : null;
  const canLink = () => Boolean(waLink && ctx.me()?.features?.linkWhatsapp);
  // נטען מהשרת כשנכנסים למסך
  let weekData = null;
  let styleData = null;
  let styleDraft = {};
  // מזהה קבוצה: וואטסאפ נגמר ב-@g.us, טלגרם מתחיל ב-tg:
  const isTelegramId = (id) => id.startsWith('tg:');
  const SOURCES = {
    wa: { path: '/groups', mine: (id) => !isTelegramId(id), loading: 'טוען את כל הקבוצות מהוואטסאפ שלך...', noun: 'קבוצות' },
    tg: { path: '/telegram/groups', mine: isTelegramId, loading: 'טוען את הקבוצות והערוצים מהטלגרם שלך...', noun: 'קבוצות וערוצים' },
  };
  const VEHICLES = [
    ['station', 'סטיישן'], ['van', 'מיניוואן (מיניק), 6-7 מקומות'], ['eight', '8 מקומות'], ['minibus', 'מיניבוס, 10 ומעלה'],
  ];

  let page = null;
  // רשימה לכל מקור: { list, error }
  let lists = { wa: null, tg: null };
  let groupFilter = '';
  let reportDraft = '';
  let saving = Promise.resolve();
  let pendingSaves = 0;

  const item = (title, note, control) => h('div', { className: 'item' },
    h('div', null, title, note ? h('p', { className: 'muted' }, note) : null), control);
  const section = (...content) => h('section', { className: 'section' }, content);
  const filters = () => ctx.me()?.filters;

  // נשמר לפי סדר, כדי שלחיצות מהירות לא ידרסו זו את זו
  function save(patch) {
    const me = ctx.me();
    Object.assign(me.filters, patch);
    ctx.render();
    pendingSaves++;
    saving = saving.then(async () => {
      try {
        const body = await api('POST', '/filters', patch);
        if (pendingSaves === 1) me.filters = body.filters;
      } catch (err) {
        toast(err.message);
        if (pendingSaves === 1) ctx.load();
      } finally {
        pendingSaves--;
      }
    });
    return saving;
  }

  function go(name) {
    if (name === 'telegram') tg.loaded = false;
    page = name;
    groupFilter = '';
    if (waLink) waLink[name === 'whatsapp' ? 'enter' : 'leave']();
    if (name === 'groups') loadGroups('wa');
    if (name === 'tgGroups') loadGroups('tg');
    if (name === 'week') loadWeek();
    if (name === 'style') loadStyle();
    if (name === 'subscription') ctx.load();
    if (name === 'support') { supportOpen = null; loadSupport(); }
    ctx.render();
  }

  async function loadWeek() {
    weekData = null;
    try {
      weekData = await api('GET', '/week');
    } catch (err) {
      weekData = { error: err.message };
    }
    if (page === 'week') ctx.render();
  }

  async function loadStyle() {
    styleData = null;
    styleDraft = {};
    try {
      styleData = await ctx.wa.loadStyle(true);
    } catch (err) {
      styleData = { error: err.message };
    }
    if (page === 'style') ctx.render();
  }

  async function copyText(text) {
    try {
      if (native.copy) native.copy(text);
      else await navigator.clipboard.writeText(text);
      toast(`הועתק: ${text}`);
    } catch {
      toast(text);
    }
  }

  // ---------- מנוי ----------
  function subscriptionScreen() {
    const b = ctx.me()?.billing;
    if (!b) return [h('p', { className: 'muted' }, 'אין חיבור לשרת. נסה שוב.')];
    if (!b.enabled) return [section(h('p', null, 'כרגע אין מנוי בתשלום. הבוט והאפליקציה פתוחים לכולם 🚖'))];
    if (b.status === 'exempt') return [section(h('p', null, '✅ החשבון שלך פטור מתשלום.'))];
    // בגרסת החנות אסור להפנות לתשלום מחוץ לגוגל פליי: רואים את מצב המנוי בלבד
    const store = ctx.device().store;
    const tone = b.blocked ? 'bad' : b.daysLeft && b.daysLeft <= 3 ? 'warn' : 'ok';
    return [
      section(
        h('h2', null, b.blocked ? '🔄 המנוי הסתיים' : `מנוי: ${b.label}`),
        h('p', { className: tone }, b.blocked
          ? (store ? 'לכן לא מגיעות נסיעות חדשות.' : 'כדי לקבל שוב נסיעות צריך לחדש.')
          : b.endText ? `בתוקף עד ${b.endText}${b.daysLeft ? ` (עוד ${b.daysLeft} ימים)` : ''}` : ''),
        b.lastPayment ? h('p', { className: 'muted' }, `תשלום אחרון: ${b.lastPayment.amount} ₪`) : null),
      store ? null : section(
        h('h2', null, `💰 ${b.price} ₪ לחודש`),
        h('p', null, 'משלמים בביט או בפייבוקס למספר:'),
        button(`📲 ${b.payPhone} (העתק)`, () => copyText(b.payPhone), 'wide'),
        h('p', { className: 'muted' }, 'אחרי התשלום: לחץ "שילמתי", ושלח לבוט בוואטסאפ צילום מסך של התשלום. החשבון נפתח מיד עם האישור.'),
        b.pending
          ? h('p', { className: 'ok' }, '⏳ התשלום מחכה לאישור. נעדכן בוואטסאפ.')
          : button('✅ שילמתי', async () => {
            const body = await api('POST', '/billing/paid', {});
            const me = ctx.me();
            if (me) me.billing = body.billing;
            toast('נשלח למנהל. שלח גם צילום מסך לבוט בוואטסאפ');
            ctx.render();
          }, 'primary wide')),
    ];
  }

  // ---------- השבוע ----------
  const statBox = (title, value) => h('div', { className: 'stat' }, h('strong', null, String(value)), h('span', null, title));
  function weekBlock(title, w) {
    if (!w) return null;
    const r = w.rides || {};
    const p = w.publish || {};
    return section(
      h('h2', null, `${title} · ${w.range}`),
      h('div', { className: 'stats' },
        statBox('הגיעו', r.received || 0), statBox('ביקשת', r.requested || 0), statBox('ביצעת', r.done || 0), statBox('הכנסה ₪', r.income || 0)),
      p.published ? h('div', { className: 'stats' },
        statBox('הפצת', p.published), statBox('מבקשים', p.requesters || 0), statBox('נתת', p.given || 0)) : null);
  }
  function weekScreen() {
    if (!weekData) return [h('p', { className: 'muted' }, 'טוען...')];
    if (weekData.error) return [h('p', { className: 'bad' }, weekData.error)];
    const off = Boolean(weekData.weeklyOff);
    return [
      weekBlock('השבוע', weekData.week),
      weekBlock('שבוע שעבר', weekData.lastWeek),
      section(item('סיכום שבועי בוואטסאפ', 'כל יום ראשון בבוקר, הודעה קצרה מהבוט',
        toggle(!off, async () => {
          const body = await api('POST', '/week/settings', { off: !off });
          weekData.weeklyOff = body.weeklyOff;
          ctx.render();
        }, 'סיכום שבועי בוואטסאפ'))),
    ];
  }

  // ---------- נוסח ההודעות: כרטיס עם בועת וואטסאפ, ועריכה ידידותית בחלון ----------
  function styleCard(title, note, custom, text, bubbleOpts, edit) {
    return section(
      h('h2', null, title),
      h('p', { className: 'muted' }, note),
      h('p', { className: 'wa-caption' }, custom ? '👁️ כך זה נראה עכשיו (הנוסח שלך)' : '👁️ כך זה נראה עכשיו (ברירת המחדל)'),
      ctx.wa.bubble(text, bubbleOpts),
      button('✏️ עריכה', edit, 'primary wide'));
  }
  function styleScreen() {
    if (!styleData) return [h('p', { className: 'muted' }, 'טוען...')];
    if (styleData.error) return [h('p', { className: 'bad' }, styleData.error)];
    const refresh = () => {
      styleData = ctx.wa.style();
      ctx.render();
    };
    return [
      h('p', { className: 'notice' }, 'כותבים פעם אחת, וזה נשמר לתמיד. בכל רגע אפשר לחזור לברירת המחדל.'),
      styleCard('🔔 התראה על נסיעה', 'איך נראית נסיעה שהבוט שולח לך בוואטסאפ.', Boolean(styleData.alert), ctx.wa.alertPreview() ?? styleData.preview.alert,
        { out: false, sender: 'תפסתי בוט' }, () => ctx.wa.editAlert({ onSaved: refresh })),
      styleCard('🚕 נסיעה שאתה מפיץ', 'איך נראית בקבוצות נסיעה שאתה מפיץ. ברירת המחדל: רק פרטי הנסיעה. אפשר להוסיף חתימה קבועה, כמו שם התחנה והטלפון.', Boolean(styleData.post), ctx.wa.postPreview() ?? styleData.preview.post,
        { out: true }, () => ctx.wa.editPost({ onSaved: refresh })),
    ];
  }

  function ask(title, note, value, props, done) {
    const input = h('input', { id: 'setting', value, ...props });
    input.setAttribute('aria-label', title);
    sheet(
      h('h2', null, title),
      note ? h('p', { className: 'muted' }, note) : null,
      input,
      button('שמור', async () => {
        await done(input.value.trim());
        closeSheet();
        ctx.render();
      }, 'primary wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  // אנדרואיד לא נותן לאפליקציה להסתיר את השורה לבד. רק הנהג יכול, במסך של הטלפון
  function askStatusLine(shown) {
    sheet(
      h('h2', null, shown ? 'להסתיר את השורה הקבועה?' : 'להחזיר את השורה הקבועה?'),
      h('p', null, `עכשיו ייפתח מסך של הטלפון בשם "חיבור להתראות (שקט)". ${shown ? 'מכבים' : 'מדליקים'} שם את המתג, וחוזרים לכאן.`),
      shown ? h('p', { className: 'muted' }, 'חשוב לכבות רק את "חיבור להתראות (שקט)", ולא את כל ההתראות של האפליקציה. הנסיעות ימשיכו להגיע. בלי השורה לא יהיו למעלה הכפתורים "עצירת חיפוש" ו"השתק".') : null,
      button('פתח את המסך', () => { closeSheet(); native.openStatusSettings(); }, 'primary wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  function valueRow(title, note, shown, action) {
    return item(title, note, button(shown, action, 'value'));
  }

  function askNumber(title, note, value, max, done) {
    ask(title, note, value || '', { className: 'number', type: 'number', inputMode: 'numeric', placeholder: '0' }, (text) => {
      const n = text === '' ? 0 : Number(text);
      if (!Number.isInteger(n) || n < 0 || n > max) throw new Error(`הקלד מספר בין 0 ל-${max}`);
      return done(n);
    });
  }

  async function loadGroups(source) {
    lists[source] = null;
    let next;
    try {
      next = { list: (await api('GET', SOURCES[source].path)).groups, error: '' };
    } catch (err) {
      next = { list: null, error: err.status === 404 ? 'צריך לעדכן את השרת כדי לבחור קבוצות טלגרם' : err.message };
    }
    lists[source] = next;
    if (page === (source === 'tg' ? 'tgGroups' : 'groups')) ctx.render();
  }

  // שמירה של מקור אחד בלי לגעת בכבויות של המקור השני
  function saveBlocked(source, ids) {
    const others = filters().blockedGroups.filter((id) => !SOURCES[source].mine(id));
    return save({ blockedGroups: [...others, ...ids] });
  }

  // נשמר כשמשחררים, ומשמיע דוגמה בעוצמה החדשה
  function volumeSlider(value) {
    const slider = h('input', { id: 'volume', type: 'range', min: 10, max: 100, step: 10, value });
    slider.setAttribute('aria-label', 'עוצמת ההקראה');
    slider.oninput = () => {
      slider.previousElementSibling.textContent = `עוצמה: ${slider.value}%`;
    };
    slider.onchange = () => {
      native.setSpeechVolume(Number(slider.value));
      // הדוגמה לפי ההגדרות: "טוק" במצב טוק, אחרת אותה הקראה כמו בנסיעה
      const info = ctx.device();
      if (info.alertSound === 'tok' && native.playTok) native.playTok();
      else ctx.speak(sampleSpeech(info));
    };
    return slider;
  }

  // טלגרם: שני חיבורים. סריקת הקבוצות (כניסה עם קוד, רק בערוץ המוצפן) וקבלת הנסיעות בבוט
  const TG_FRESH = () => ({ loaded: false, status: null, error: '', stage: 'idle', number: '' });
  let tg = TG_FRESH();
  async function loadTelegram() {
    tg.error = '';
    try {
      tg.status = await api('GET', '/telegram');
    } catch (err) {
      // שרת ישן: רק בערוץ המוצפן
      try {
        tg.status = err.status === 404 ? { ...(await ctx.secure('telegramStatus', {})), bot: { enabled: false } } : null;
        if (!tg.status) tg.error = err.message;
      } catch (inner) {
        tg.error = inner.status === 410 || inner.status === 425
          ? 'כדי לחבר טלגרם מהאפליקציה, חבר קודם את הצ\'אטים בלשונית וואטסאפ. כך הקוד והסיסמה עוברים מוצפנים.'
          : inner.message;
      }
    }
    tg.loaded = true;
    const me = ctx.me();
    if (me && tg.status) me.telegram = { ...(me.telegram || {}), connected: Boolean(tg.status.connected) };
    if (page === 'telegram') ctx.render();
  }
  const reloadTelegram = () => { tg.loaded = false; ctx.render(); };

  // הקישור לבוט אישי וחתום: בערוץ המוצפן, ובלעדיו נשלח לנהג בוואטסאפ
  async function openBot() {
    if (ctx.chatsPaired() && native.openTelegram) {
      const r = await ctx.secure('telegramBotLink', {});
      native.openTelegram(r.link);
      toast('בטלגרם לחץ Start, וחזור לכאן');
      return;
    }
    await api('POST', '/telegram/guide');
    toast('שלחתי לך בוואטסאפ את הקישור האישי לבוט. לחץ עליו ואז Start.');
  }

  function botSection(bot) {
    if (!bot?.enabled) return null;
    return section(
      h('h2', null, 'לקבל את הנסיעות גם בטלגרם'),
      bot.linked
        ? [h('p', { className: 'ok' }, `✅ מחובר לבוט${bot.username ? ` @${bot.username}` : ''}`),
          h('p', { className: 'muted' }, 'הנסיעות מגיעות גם לצ\'אט עם הבוט. להפסקה שלח לבוט /stop.')]
        : [h('p', { className: 'muted' }, 'הבוט שולח לך כל נסיעה מתאימה בטלגרם, עם כפתור לבקשה.'),
          button('פתח את הבוט בטלגרם', openBot, 'primary wide'),
          h('p', { className: 'muted' }, ctx.chatsPaired() && native.openTelegram
            ? 'טלגרם ייפתח בצ\'אט עם הבוט. לוחצים Start (התחל) וחוזרים לכאן.'
            : 'הקישור האישי יישלח אליך בוואטסאפ מהבוט. לוחצים עליו ואז Start בטלגרם.'),
          button('כבר לחצתי Start, בדוק שוב', reloadTelegram, 'link wide')]);
  }

  async function disconnectTelegram() {
    if (ctx.chatsPaired()) await ctx.secure('telegramDisconnect', {});
    else await api('POST', '/telegram/disconnect');
    closeSheet();
    tg = TG_FRESH();
    toast('הטלגרם נותק');
    ctx.render();
  }

  function scanSection(s) {
    const head = h('h2', null, 'נסיעות מהקבוצות שלך בטלגרם');
    if (s.connected) {
      return section(head,
        h('p', { className: 'ok' }, '✅ הטלגרם מחובר'),
        h('p', { className: 'muted' }, 'נסיעות מהקבוצות והערוצים שלך בטלגרם מגיעות כמו מוואטסאפ.'),
        button('בחר קבוצות וערוצים', () => go('tgGroups'), 'wide'),
        button('נתק את הטלגרם', () => sheet(
          h('h2', null, 'לנתק את הטלגרם?'),
          h('p', { className: 'muted' }, 'לא יגיעו יותר נסיעות מהקבוצות בטלגרם עד שתחבר שוב.'),
          button('נתק', disconnectTelegram, 'dark wide'),
          button('ביטול', closeSheet, 'link wide')), 'danger wide'));
    }
    // הקוד והסיסמה עוברים רק מוצפנים
    if (!ctx.chatsPaired()) {
      return section(head,
        h('p', null, 'מתחברים עם קוד שטלגרם שולח לך. כדי שהקוד יעבור מוצפן, חבר קודם את הצ\'אטים בלשונית וואטסאפ (פעם אחת).'),
        button('לחיבור הצ\'אטים', () => ctx.goChats(), 'primary wide'),
        h('p', { className: 'muted' }, 'אפשר גם בלי האפליקציה: שלח לבוט בוואטסאפ "חבר טלגרם".'),
        button('שלח לי את המדריך בוואטסאפ', async () => {
          await api('POST', '/telegram/guide');
          toast('המדריך נשלח אליך בוואטסאפ');
        }, 'wide'));
    }
    const me = ctx.me();
    if (tg.stage === 'idle') {
      const number = h('input', { id: 'tg-phone', className: 'number', type: 'tel', inputMode: 'tel', value: tg.number || (me ? local(me.phone) : ''), placeholder: '05X-XXXXXXX' });
      number.setAttribute('aria-label', 'מספר הטלגרם');
      return section(head,
        h('p', null, 'מספר הטלגרם שלך. אפשר גם מספר אחר מהוואטסאפ.'),
        number,
        button('שלח לי קוד בטלגרם', async () => {
          tg.number = number.value.trim();
          const r = await ctx.secure('telegramRequest', { phone: tg.number });
          if (r.alreadyConnected) return reloadTelegram();
          tg.stage = 'code';
          toast('הקוד נשלח לאפליקציית טלגרם');
          ctx.render();
        }, 'primary wide'),
        h('p', { className: 'muted' }, 'הקוד מגיע בהודעה מ-Telegram בתוך אפליקציית טלגרם, לא ב-SMS.'));
    }
    const code = h('input', { id: 'tg-code', className: 'number', type: 'tel', inputMode: 'numeric', autocomplete: 'one-time-code', placeholder: '12345' });
    code.setAttribute('aria-label', 'קוד מטלגרם');
    const pass = h('input', { id: 'tg-pass', type: 'password', autocomplete: 'current-password', placeholder: 'סיסמה דו-שלבית' });
    pass.setAttribute('aria-label', 'סיסמה דו-שלבית');
    return section(head,
      tg.stage === 'code'
        ? [h('p', null, `הקלד את הקוד שהגיע לטלגרם של ${tg.number}.`), code]
        : [h('p', null, 'בחשבון מוגדרת סיסמה דו-שלבית. הקלד אותה. היא עוברת מוצפנת ולא נשמרת.'), pass],
      button('חבר', async () => {
        const r = await ctx.secure('telegramVerify', tg.stage === 'code' ? { code: code.value } : { password: pass.value });
        pass.value = '';
        if (r.need2FA) { tg.stage = 'password'; ctx.render(); return; }
        toast('הטלגרם חובר');
        tg = TG_FRESH();
        ctx.render();
      }, 'primary wide'),
      button('התחל מחדש', () => { tg.stage = 'idle'; ctx.render(); }, 'link wide'));
  }

  function telegramScreen() {
    if (!tg.loaded) {
      loadTelegram();
      return [h('p', { className: 'muted' }, 'בודק את חיבור הטלגרם...')];
    }
    if (tg.error && !tg.status) {
      return [section(h('p', { className: 'banner' }, tg.error), button('נסה שוב', reloadTelegram, 'wide'))];
    }
    const s = tg.status || {};
    if (!s.available) return [section(h('p', { className: 'notice' }, 'טלגרם לא מוגדר בשרת. פנה למנהל.'))];
    return [
      h('p', { className: 'notice' }, 'יש שני חיבורים נפרדים. אפשר אחד מהם או את שניהם.'),
      scanSection(s),
      botSection(s.bot),
    ];
  }

  // דיווח: הנהג כותב מה קרה, ונשלחים גם הנסיעה האחרונה, החיפוש וההגדרות
  function reportScreen() {
    const text = h('textarea', { id: 'report-text', rows: 6, maxLength: 1000, placeholder: 'מה קרה? לדוגמה: הגיעה נסיעה שלא מתאימה לחיפוש, ההקראה אמרה משהו לא נכון, המרחק לא נכון...', value: reportDraft });
    text.setAttribute('aria-label', 'מה קרה');
    text.oninput = () => { reportDraft = text.value; };
    return [section(
      text,
      h('p', { className: 'muted' }, 'יחד עם הדיווח נשלחים: הנסיעה האחרונה שקיבלת, החיפוש הפעיל וההגדרות שבחרת. לא נשלחים צ\'אטים ומיקום.'),
      button('שלח דיווח', async () => {
        const value = text.value.trim();
        if (value.length < 3) throw new Error('כתוב מה קרה');
        // רק ההגדרות שעוזרות לבדוק, בלי רשימת הצ'אטים
        const info = ctx.device();
        const keys = ['version', 'alerts', 'notifications', 'battery', 'speech', 'speechMode', 'speakPrice', 'speakParts', 'voice', 'location', 'locationAllowed', 'maxKm', 'chatKey', 'sleeping'];
        const device = Object.fromEntries(keys.map((key) => [key, info[key]]));
        await api('POST', '/report', { text: value, device });
        reportDraft = '';
        toast('הדיווח נשלח. תודה!');
        page = null;
        ctx.render();
      }, 'primary wide'))];
  }

  const blockedCount = (f, source) => f.blockedGroups.filter(SOURCES[source].mine).length;

  function groupsScreen(source) {
    const f = filters();
    const pageName = source === 'tg' ? 'tgGroups' : 'groups';
    const state = lists[source];
    if (!f || state?.error) {
      return [h('p', { className: 'banner' }, state?.error || 'אין חיבור לשרת'), button('נסה שוב', () => go(pageName), 'wide')];
    }
    if (!state) return [h('p', { className: 'muted' }, SOURCES[source].loading)];
    const groups = state.list;

    const preferred = new Set(f.preferredGroups || []);
    const count = h('p', { className: 'notice pick-count' },
      `${groups.length} ${SOURCES[source].noun}, ${groups.filter((g) => f.blockedGroups.includes(g.id)).length} כבויות. ${source === 'tg' ? 'קבוצה או ערוץ חדשים תמיד דולקים.' : 'קבוצה חדשה תמיד דולקת.'}`);
    // אותו בורר כמו ברשימות ההפצה: מתג = לקבל ממנה נסיעות. ⭐ = מועדפת (אותה נסיעה מכמה קבוצות מגיעה ממנה)
    const picker = ctx.groupPicker({
      groups,
      query: groupFilter,
      onQuery: (q) => { groupFilter = q; },
      isOn: (g) => !f.blockedGroups.includes(g.id),
      note: (g) => [preferred.has(g.id) ? '⭐ מועדפת' : '', g.size ? `${g.size} חברים` : g.channel ? 'ערוץ' : ''].filter(Boolean).join(' · '),
      onToggle: (g) => {
        const on = !f.blockedGroups.includes(g.id);
        return save({ blockedGroups: on ? [...f.blockedGroups, g.id] : f.blockedGroups.filter((id) => id !== g.id) });
      },
      extra: source === 'wa' ? (g) => {
        const on = preferred.has(g.id);
        const star = button(on ? '⭐' : '☆', async () => {
          await save({ preferredGroups: on ? [...preferred].filter((id) => id !== g.id) : [...preferred, g.id] });
          toast(on ? 'כבר לא מועדפת' : '⭐ מועדפת: כשאותה נסיעה מגיעה מכמה קבוצות, ת יישלח כאן');
        }, on ? 'star on' : 'star', on ? `${g.name}: בטל מועדפת` : `${g.name}: קבוצה מועדפת`);
        return star;
      } : null,
    });
    const search = picker.search;
    search.id = 'group-filter';
    return [
      count,
      source === 'wa' ? h('p', { className: 'muted' }, 'מתג = לקבל נסיעות מהקבוצה. ⭐ = קבוצה מועדפת: כשאותה נסיעה מגיעה מכמה קבוצות, היא מגיעה אליך מהמועדפת ו"ת" נשלח שם.') : null,
      search,
      h('div', { className: 'actions' },
        button('הדלק הכול', () => saveBlocked(source, [])),
        button('כבה הכול', () => {
          sheet(
            h('h2', null, source === 'tg' ? 'לכבות את כל הקבוצות והערוצים בטלגרם?' : 'לכבות את כל הקבוצות?'),
            h('p', { className: 'muted' }, source === 'tg' ? 'לא יגיעו נסיעות מטלגרם עד שתדליק.' : 'לא יגיעו נסיעות עד שתדליק קבוצות.'),
            button('כבה הכול', async () => {
              closeSheet();
              await saveBlocked(source, groups.map((g) => g.id));
            }, 'dark wide'),
            button('ביטול', closeSheet, 'link wide'));
        })),
      picker.list,
    ];
  }

  const pages = {
    whatsapp: () => (waLink ? waLink.screen() : []),
    filters() {
      const f = filters();
      if (!f) return [h('p', { className: 'muted' }, 'אין חיבור לשרת. נסה שוב.')];
      return [
        h('p', { className: 'notice' }, 'חל גם על הנסיעות שהבוט שולח לך בוואטסאפ.'),
        section(
          valueRow('קבוצות וואטסאפ', 'מאילו קבוצות לקבל נסיעות, וקבוצות מועדפות ⭐',
            [blockedCount(f, 'wa') ? `${blockedCount(f, 'wa')} כבויות` : 'כולן', (f.preferredGroups || []).length ? `⭐ ${f.preferredGroups.length}` : ''].filter(Boolean).join(' · '), () => go('groups')),
          // רק לנהג שהטלגרם שלו מחובר
          ctx.me()?.telegram?.connected
            ? valueRow('קבוצות וערוצים בטלגרם', 'בחר מאילו קבוצות וערוצים בטלגרם לקבל נסיעות',
              blockedCount(f, 'tg') ? `${blockedCount(f, 'tg')} כבויים` : 'כולם', () => go('tgGroups'))
            : null),
        section(
          h('h2', null, 'מחיר'),
          valueRow('מחיר מינימום', 'נסיעה בלי מחיר עדיין תגיע', f.minPrice ? `₪${f.minPrice}` : 'ללא',
            () => askNumber('מחיר מינימום', '0 = ללא הגבלה', f.minPrice, 5000, (n) => save({ minPrice: n }))),
          item('רק נסיעות עם מחיר', '', toggle(f.requirePrice, () => save({ requirePrice: !f.requirePrice }), 'רק נסיעות עם מחיר'))),
        section(
          h('h2', null, 'משלוחים'),
          segments([['all', 'הכול'], ['none', 'בלי משלוחים'], ['only', 'רק משלוחים']], f.deliveries,
            (value) => save({ deliveries: value }))),
        section(
          h('h2', null, 'זמן'),
          valueRow('נסיעות מתוזמנות', 'עד כמה דקות קדימה. נסיעה בלי שעה תמיד תגיע',
            f.maxAheadMin ? `עד ${f.maxAheadMin} דק'` : 'הכול',
            () => askNumber('עד כמה דקות קדימה?', '0 = הכול. כשיש הגבלה, גם נסיעות של מחר לא יגיעו', f.maxAheadMin, 720,
              (n) => save({ maxAheadMin: n })))),
        section(
          h('h2', null, 'הודעות חוזרות'),
          h('p', { className: 'muted' }, 'אותה נסיעה שמתפרסמת שוב (או בכמה קבוצות) לא תגיע שוב בתוך:'),
          segments([2, 5, 10, 15, 30].map((n) => [n, `${n} דק'`]), f.dedupeMinutes ?? 5,
            (value) => save({ dedupeMinutes: value })),
          // רק לנהג שהטלגרם שלו מחובר, ומול שרת שמכיר את האיחוד
          ctx.me()?.telegram?.connected && ctx.me()?.features?.mergeSources
            ? item('לאחד נסיעות מטלגרם ומוואטסאפ', 'אותה נסיעה בשניהם מגיעה פעם אחת, בשני צבעים ועם שני כפתורי תפיסה. כבוי = כל אחת מגיעה בנפרד',
              toggle(f.mergeSources !== false, () => save({ mergeSources: f.mergeSources === false }), 'לאחד נסיעות מטלגרם ומוואטסאפ'))
            : null),
        section(
          h('h2', null, 'סוג רכב'),
          h('p', { className: 'muted' }, 'כבוי = נסיעות שמבקשות רכב כזה לא יגיעו.'),
          VEHICLES.map(([key, label]) => {
            const shown = !f.hideVehicles.includes(key);
            return item(label, '', toggle(shown, () => save({
              hideVehicles: shown ? [...f.hideVehicles, key] : f.hideVehicles.filter((v) => v !== key),
            }), label));
          })),
        section(
          h('h2', null, 'דרישות בנסיעה'),
          item('נסיעות עם כיסא תינוק', '', toggle(!f.hideChildSeat, () => save({ hideChildSeat: !f.hideChildSeat }), 'נסיעות עם כיסא תינוק')),
          item('נסיעות עם קבלה', '', toggle(!f.hideReceipt, () => save({ hideReceipt: !f.hideReceipt }), 'נסיעות עם קבלה'))),
        section(
          h('h2', null, 'מילים חסומות'),
          h('p', { className: 'muted' }, 'נסיעה עם אחת המילים לא תגיע.'),
          h('div', { className: 'chips' },
            f.blockedWords.map((w) => button([icon('close'), w],
              () => save({ blockedWords: f.blockedWords.filter((x) => x !== w) }), 'chip', `הסר ${w}`)),
            button('+ מילה', () => ask('מילה לחסימה', '', '', { maxLength: 40 }, (text) => {
              if (!text) throw new Error('הקלד מילה');
              return save({ blockedWords: [...f.blockedWords, text] });
            }), 'chip add'))),
        section(
          h('h2', null, 'סדרנים ותחנות חסומים'),
          h('p', { className: 'muted' }, 'נסיעות מהם לא יגיעו, גם לא בוואטסאפ. חוסמים גם ישר מהנסיעה: "🚫 חסום סדרן".'),
          h('div', { className: 'chips' },
            (f.blockedDispatchers || []).map((p) => {
              const shown = String(p).replace(/^972/, '0');
              return button([icon('close'), `📞 ${shown}`],
                () => save({ blockedDispatchers: f.blockedDispatchers.filter((x) => x !== p) }), 'chip', `בטל חסימה ${shown}`);
            }),
            (f.blockedStations || []).map((s) => button([icon('close'), `🏢 ${s}`],
              () => save({ blockedStations: f.blockedStations.filter((x) => x !== s) }), 'chip', `בטל חסימה ${s}`)),
            button('+ מספר', () => ask('מספר הסדרן לחסימה', '', '', { type: 'tel', inputMode: 'tel', maxLength: 16, placeholder: '050-1234567' }, (text) => {
              if (!/^\+?[\d\s-]{9,16}$/.test(text)) throw new Error('הקלד מספר נייד');
              return save({ blockedDispatchers: [...(f.blockedDispatchers || []), text] });
            }), 'chip add'),
            button('+ תחנה', () => ask('שם התחנה לחסימה', 'כל נסיעה שכתוב בה השם הזה, או שנשלחת בשם הזה, לא תגיע.', '', { maxLength: 40, placeholder: 'למשל: תחנת 8080' }, (text) => {
              if (text.length < 2) throw new Error('הקלד את שם התחנה');
              return save({ blockedStations: [...(f.blockedStations || []), text] });
            }), 'chip add'))),
      ];
    },

    groups: () => groupsScreen('wa'),
    tgGroups: () => groupsScreen('tg'),
    report: () => reportScreen(),

    claim() {
      const f = filters();
      if (!f) return [h('p', { className: 'muted' }, 'אין חיבור לשרת. נסה שוב.')];
      return [section(
        valueRow('נוסח הבקשה', 'מה נשלח כשלוחצים ת', f.claimText,
          () => ask('נוסח הבקשה', 'לדוגמה: תן, ת, ת מקום', f.claimText, { maxLength: 40 }, (text) => {
            if (!text) throw new Error('הקלד נוסח');
            return save({ claimText: text });
          })),
        h('p', { className: 'muted' }, 'כפתור השעון בנסיעה מוסיף זמן הגעה, או שולח טקסט חופשי.'),
        h('p', { className: 'muted' }, 'כשכתוב בנסיעה "לבקש פה" נשלח "תן" למספר הזה, ולדרייבוט נשלח הקוד שלו.'))];
    },

    location() {
      const info = ctx.device();
      const on = info.location && info.locationAllowed;
      return [section(
        item('הצג מרחק מהנסיעה', 'המיקום נשאר בטלפון. לשרת הוא נשלח רק בחיפוש סביבך: פעם אחת, או כל הזמן בחיפוש שזז איתך',
          toggle(on, () => { native.setLocation(!on); ctx.render(); }, 'הצג מרחק מהנסיעה')),
        info.location && !info.locationAllowed
          ? h('div', { className: 'banner' }, h('p', null, 'הטלפון לא אישר גישה למיקום.'),
            button('אשר מיקום', () => native.setLocation(true), 'primary wide'))
          : null,
        valueRow('מרחק מקסימלי', 'נסיעה רחוקה יותר לא תוצג ולא תוקרא. בוואטסאפ היא עדיין תגיע',
          info.maxKm ? `${info.maxKm} ק"מ` : 'ללא',
          () => askNumber('מרחק מקסימלי בק"מ', '0 = ללא הגבלה', info.maxKm, 300, (n) => native.setMaxKm(n))),
        h('p', { className: 'muted' }, 'המרחק הוא הערכה עד מרכז העיר או השכונה של האיסוף, לא עד הכתובת.'))];
    },

    speech() {
      const info = ctx.device();
      // גרסת אפליקציה ישנה בלי "טוק": המסך הקודם
      const canTok = Boolean(native.setAlertSound);
      const tok = canTok && info.alertSound === 'tok';
      const soundChoice = canTok ? [
        h('p', { className: 'sub' }, 'מה שומעים כשמגיעה נסיעה'),
        segments([['read', '🗣️ הקראה'], ['tok', '🔔 רק "טוק" קצר']], tok ? 'tok' : 'read',
          (value) => { native.setAlertSound(value); ctx.render(); }),
        h('p', { className: 'muted' }, tok
          ? 'צליל קצר אחד על כל נסיעה, בלי לקרוא אותה. מסתכלים במסך כשרוצים.'
          : 'צפצוף ואז פרטי הנסיעה בקול.'),
      ] : null;
      if (tok) {
        return [section(
          item('צליל על נסיעות חדשות', '"טוק" קצר, גם כשהאפליקציה סגורה.',
            toggle(info.speech, ctx.toggleSpeech, 'צליל על נסיעות חדשות')),
          soundChoice,
          native.setSpeakScreenOff ? item('גם כשהמסך כבוי', 'כבוי = רק כשהמסך דלוק',
            toggle(Boolean(info.speakScreenOff), () => { native.setSpeakScreenOff(!info.speakScreenOff); ctx.render(); }, 'גם כשהמסך כבוי')) : null,
          item('לכבד מצב שקט', 'כבוי = מצלצל גם בשקט ובנא לא להפריע',
            toggle(info.respectQuiet, () => { native.setRespectQuiet(!info.respectQuiet); ctx.render(); }, 'לכבד מצב שקט')),
          info.muted ? h('p', { className: 'banner' }, 'עוצמת המדיה על אפס, ולכן לא תשמע את הצליל.') : null,
          h('p', { className: 'sub' }, `עוצמה: ${info.speechVolume}%`),
          volumeSlider(info.speechVolume),
          button('השמע דוגמה', () => native.playTok(), 'wide'),
          h('p', { className: 'muted' }, 'בשיחה אין צליל. העוצמה היא חלק מעוצמת המדיה של הטלפון.'))];
      }
      return [section(
        item('הקרא נסיעות חדשות', 'צפצוף ואז פרטי הנסיעה, גם כשהאפליקציה סגורה.',
          toggle(info.speech, ctx.toggleSpeech, 'הקרא נסיעות חדשות')),
        soundChoice,
        native.setSpeakScreenOff ? item('להקריא גם כשהמסך כבוי', 'כבוי = מקריא רק כשהמסך דלוק',
          toggle(Boolean(info.speakScreenOff), () => { native.setSpeakScreenOff(!info.speakScreenOff); ctx.render(); }, 'להקריא גם כשהמסך כבוי')) : null,
        h('p', { className: 'muted' }, 'בשיחה לא מקריא. אחרי השיחה מקריא רק את הנסיעה האחרונה, אם הגיעה בדקה האחרונה. השאר נמצאות ברשימה.'),
        info.voice === 'missing'
          ? h('div', { className: 'banner' }, h('p', null, 'לא נמצא קול בעברית בטלפון.'), button('איך מתקנים', ctx.voiceHelp, 'primary wide'))
          : null,
        info.muted ? h('p', { className: 'banner' }, 'עוצמת המדיה על אפס, ולכן לא תשמע הקראה.') : null,
        item('לכבד מצב שקט', 'כבוי = מקריא גם בשקט ובנא לא להפריע',
          toggle(info.respectQuiet, () => { native.setRespectQuiet(!info.respectQuiet); ctx.render(); }, 'לכבד מצב שקט')),
        h('p', { className: 'sub' }, 'מה להקריא'),
        segments([['detail', 'עם פרטים'], ['short', 'בלי פרטים']], info.speechMode === 'short' ? 'short' : 'detail',
          (value) => { native.setSpeechMode(value); ctx.render(); }),
        h('p', { className: 'muted' }, info.speechMode === 'short'
          ? 'רק מאיפה לאן. למשל "מבית שמש לירושלים" או "פנימי בית שמש, מרמה דלת לרמה בית".'
          : 'מאיפה לאן, כתובת האיסוף, היעד, השעה ופרטים חשובים כמו גודל רכב. למשל "מבית שמש לירושלים. איסוף מנהר הדן, רמה דלת. בשעה 8:30". בלי תחנה, סדרן ומילים מיותרות.'),
        item('להקריא גם מחיר', '', toggle(info.speakPrice, () => { native.setSpeakPrice(!info.speakPrice); ctx.render(); }, 'להקריא גם מחיר')),
        ...speechPartItems(info),
        h('p', { className: 'sub' }, `עוצמה: ${info.speechVolume}%`),
        volumeSlider(info.speechVolume),
        h('p', { className: 'sub' }, 'מהירות'),
        segments([['slow', 'איטי'], ['normal', 'רגיל'], ['fast', 'מהיר']], info.speechRate,
          (value) => { native.setSpeechRate(value); ctx.render(); }),
        button('השמע דוגמה', () => ctx.speak(sampleSpeech(ctx.device())), 'wide'),
        h('p', { className: 'muted' }, 'העוצמה היא חלק מעוצמת המדיה של הטלפון.'))];
    },

    alerts() {
      const info = ctx.device();
      // רשימה קצרה של בחירות, ואם נשמר ערך אחר הוא נשאר מסומן
      const choices = (list, current) => (list.some(([v]) => v === current) ? list
        : [...list, [current, current]].sort((a, b) => a[0] - b[0]));
      const muteNote = info.mutedChats.length ? `${info.mutedChats.length} בלי התראה` : 'הכול';
      return [section(
        h('h2', null, 'נסיעות'),
        item('התראה על נסיעה חדשה', 'כבוי = בלי התראה וגם בלי הקראה',
          toggle(info.alerts, () => { native.setAlerts(!info.alerts); ctx.render(); }, 'התראה על נסיעה חדשה')),
        info.alerts ? h('p', { className: 'sub' }, 'כמה זמן היא קופצת על המסך') : null,
        info.alerts ? segments(choices([[0, 'רגיל'], [5, '5 שנ\''], [10, '10 שנ\''], [30, '30 שנ\'']], info.popupSeconds),
          info.popupSeconds, (value) => { native.setPopupSeconds(value); ctx.render(); }) : null,
        info.alerts ? h('p', { className: 'sub' }, 'כמה זמן היא נשארת למעלה ברשימת ההתראות') : null,
        info.alerts ? segments(choices([[3, '3 דק\''], [10, '10 דק\''], [25, '25 דק\''], [60, 'שעה']], info.alertMinutes),
          info.alertMinutes, (value) => { native.setAlertMinutes(value); ctx.render(); }) : null),
      section(
        h('h2', null, 'השורה הקבועה למעלה'),
        item('"מחובר, ממתין לנסיעות"', info.statusShown
          ? 'מופיעה כל עוד יש חיפוש, ויש בה כפתורי "עצירת חיפוש" ו"השתק"'
          : 'מוסתרת. החיפוש וההתראות על נסיעות ממשיכים לעבוד כרגיל',
          toggle(info.statusShown, () => askStatusLine(info.statusShown), 'השורה הקבועה למעלה'))),
      section(
        h('h2', null, 'הודעות פרטיות (צ\'אטים)'),
        item('התראה למעלה בטלפון', info.chatAlerts
          ? 'הודעה חדשה קופצת למעלה, בלי צליל'
          : 'כבוי = לא קופץ כלום למעלה. ההודעות מחכות לך בלשונית וואטסאפ באפליקציה',
          toggle(info.chatAlerts, () => { native.setChatAlerts(!info.chatAlerts); ctx.render(); }, 'התראה למעלה בטלפון על הודעות פרטיות')),
        info.chatAlerts ? valueRow('צ\'אטים בלי התראה', 'למשל צ\'אט שכבר מתריע בוואטסאפ', muteNote, () => go('chatMute')) : null,
        privateOnlySearching()),
      section(
        h('h2', null, 'לא מגיעות התראות?'),
        button('שלח התראת בדיקה', () => native.testNotification(), 'wide'),
        button('צליל והרשאות', () => native.fixNotifications(), 'wide'),
        info.battery ? null : button('ביטול הגבלת סוללה', () => native.fixBattery(), 'wide'))];
    },

    display() {
      const flag = (key, fallback, title, note) => item(title, note,
        toggle(ctx.pref(key, fallback), () => { ctx.setPref(key, !ctx.pref(key, fallback)); ctx.render(); }, title));
      return [section(
        h('h2', null, 'מצב תצוגה'),
        segments([['light', 'בהיר'], ['dark', 'כהה'], ['auto', 'אוטומטי']], ctx.pref('theme', 'light'), (value) => {
          ctx.setPref('theme', value);
          ctx.applySize();
          ctx.render();
        }),
        h('p', { className: 'muted' }, 'אוטומטי = לפי מצב הלילה של הטלפון.')),
      section(
        h('h2', null, 'גודל טקסט'),
        segments([['xs', 'קטן מאוד'], ['small', 'קטן'], ['normal', 'רגיל'], ['large', 'גדול'], ['huge', 'ענק'], ['giant', 'ענק מאוד']],
          ctx.pref('size', 'normal'), (value) => {
            ctx.setPref('size', value);
            ctx.applySize();
            ctx.render();
          })),
      section(
        h('h2', null, 'צפיפות המסך'),
        segments([['compact', 'צפוף'], ['normal', 'רגיל'], ['roomy', 'מרווח']], ctx.pref('density', 'compact'), (value) => {
          ctx.setPref('density', value);
          ctx.applySize();
          ctx.render();
        }),
        h('p', { className: 'muted' }, 'צפוף = יותר נסיעות במסך, כפתורים קטנים יותר.'),
        h('p', { className: 'sub' }, 'כמה שורות מההודעה להציג'),
        segments([[2, '2'], [3, '3'], [5, '5'], [0, 'הכול']], ctx.pref('lines', 3), (value) => {
          ctx.setPref('lines', value);
          ctx.applySize();
          ctx.render();
        }),
        h('p', { className: 'muted' }, 'לחיצה על ההודעה בנסיעה פותחת את כולה.')),
      section(
        h('h2', null, 'בכל נסיעה'),
        flag('showKm', true, 'מרחק ממך', 'צריך מיקום פעיל'),
        flag('showEta', true, 'זמן נסיעה משוער', 'הערכה לפי המרחק. "מרחק אמיתי" בנסיעה מחשב מסלול'),
        flag('askBusy', false, 'לשאול לפני מעבר לתפוס', 'כבוי = המתג עובר לתפוס מיד')),
      section(
        item('תיבת פנוי מוקטנת', 'החץ בתיבה פותח וסוגר',
          toggle(ctx.pref('compact', true), () => { ctx.setPref('compact', !ctx.pref('compact', true)); ctx.render(); }, 'תיבת פנוי מוקטנת')))];
    },

    // תשובות מוכנות בצ'אט עם הסדרן: הנהג בונה לבד. לחיצה בצ'אט רק ממלאת את התיבה
    replies() {
      const saved = ctx.pref('replies', null);
      const pick = { auto: Boolean(saved?.auto), own: Array.isArray(saved?.own) ? saved.own.filter((t) => typeof t === 'string') : [] };
      const keep = (next) => { ctx.setPref('replies', next); ctx.render(); };
      const input = h('input', { className: 'reply-new', placeholder: 'למשל: אני בדרך', maxLength: 200, autocomplete: 'off' });
      input.setAttribute('aria-label', 'תשובה חדשה');
      const add = () => {
        const text = input.value.trim();
        if (!text) return toast('כתוב את התשובה');
        if (pick.own.includes(text)) return toast('התשובה הזו כבר ברשימה');
        if (pick.own.length >= 12) return toast('אפשר עד 12 תשובות');
        keep({ ...pick, own: [...pick.own, text] });
      };
      input.onkeydown = (event) => { if (event.key === 'Enter') add(); };
      const row = (text, i) => h('div', { className: 'reply-row' },
        h('span', { className: 'reply-text' }, text),
        button(icon('edit'), () => ask('עריכת תשובה', '', text, { maxLength: 200 }, (value) => {
          const next = value.trim();
          if (!next) return;
          keep({ ...pick, own: pick.own.map((t, j) => (j === i ? next : t)) });
        }), 'plain', 'ערוך'),
        button(icon('trash'), () => keep({ ...pick, own: pick.own.filter((_, j) => j !== i) }), 'plain', 'מחק'));
      return [
        section(
          h('p', { className: 'muted' }, 'התשובות מופיעות מעל תיבת ההודעה בצ\'אט עם הסדרן. לחיצה רק ממלאת את התיבה, ושולחים בכפתור השליחה.'),
          pick.own.length ? h('div', { className: 'reply-list' }, pick.own.map(row)) : h('p', { className: 'muted' }, 'אין תשובות. בלי תשובות, שום דבר לא מופיע בצ\'אט.'),
          h('div', { className: 'reply-add' }, input, button('הוסף', add, 'primary'))),
        section(
          item('הצעות אוטומטיות לפי הנסיעה', 'למשל "אני בדרך, אגיע בעוד 9 דק\'" או "אפשר את הטלפון של הלקוח?"',
            toggle(pick.auto, () => keep({ ...pick, auto: !pick.auto }), 'הצעות אוטומטיות לפי הנסיעה'))),
      ];
    },

    // הכפתורים מתחת לצ'אט עם בוט התחנה בטלגרם (0, 3, 5...): סדר, טקסט, הוספה ומחיקה. נשמר בטלפון
    tgKeys() {
      const keys = ctx.tgKeys();
      const max = ctx.TG_KEYS_MAX;
      const keep = (next) => { ctx.setPref('tgKeys', next); ctx.render(); };
      const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();
      const input = h('input', { className: 'reply-new', placeholder: 'למשל: 20 או "אני בדרך"', maxLength: 30, autocomplete: 'off' });
      input.setAttribute('aria-label', 'כפתור חדש');
      const add = () => {
        const text = clean(input.value);
        if (!text) return toast('כתוב מה יישלח');
        if (keys.includes(text)) return toast('הכפתור הזה כבר קיים');
        if (keys.length >= max) return toast(`אפשר עד ${max} כפתורים`);
        keep([...keys, text]);
      };
      input.onkeydown = (event) => { if (event.key === 'Enter') add(); };
      const move = (i, by) => {
        const next = keys.slice();
        [next[i], next[i + by]] = [next[i + by], next[i]];
        keep(next);
      };
      const row = (text, i) => {
        const up = button(icon('up'), () => move(i, -1), 'plain', 'הזז למעלה (ימינה בצ\'אט)');
        const down = button(icon('down'), () => move(i, 1), 'plain', 'הזז למטה (שמאלה בצ\'אט)');
        up.disabled = i === 0;
        down.disabled = i === keys.length - 1;
        return h('div', { className: 'reply-row tg-key-row' },
          h('span', { className: 'tg-key-sample' }, text),
          h('span', { className: 'reply-text muted' }, /^\d{1,3}$/.test(text) ? `${text} דק'` : ''),
          up, down,
          button(icon('edit'), () => ask('עריכת כפתור', 'מה שתכתוב יופיע על הכפתור ויישלח לבוט בדיוק כך', text, { maxLength: 30 }, (value) => {
            const next = clean(value);
            if (!next) throw new Error('כתוב מה יישלח');
            if (next !== text && keys.includes(next)) throw new Error('הכפתור הזה כבר קיים');
            ctx.setPref('tgKeys', keys.map((t, j) => (j === i ? next : t)));
          }), 'plain', 'ערוך'),
          button(icon('trash'), () => keep(keys.filter((_, j) => j !== i)), 'plain', 'מחק'));
      };
      const isDefault = JSON.stringify(keys) === JSON.stringify(ctx.TG_KEYS_DEFAULT);
      return [
        section(
          h('p', { className: 'muted' }, 'הכפתורים מופיעים בצ\'אט עם בוט התחנה בטלגרם, לפי הסדר כאן (הראשון מימין). לחיצה שולחת לבוט מיד את מה שכתוב על הכפתור. מספר נשלח כמספר בלבד (למשל "5"), ועל הכפתור כתוב גם דק\'. אפשר להגיע לכאן גם מהכפתור למעלה בצ\'אט עם הבוט.'),
          keys.length ? h('div', { className: 'reply-list' }, keys.map(row)) : h('p', { className: 'muted' }, 'אין כפתורים. בצ\'אט עם הבוט לא יופיעו כפתורים.'),
          keys.length < max ? h('div', { className: 'reply-add' }, input, button('הוסף', add, 'primary')) : h('p', { className: 'muted' }, `הגעת למקסימום של ${max} כפתורים.`)),
        isDefault ? null : button(`החזר לברירת המחדל (${ctx.TG_KEYS_DEFAULT.join(', ')})`, () => keep(ctx.TG_KEYS_DEFAULT.slice()), 'wide'),
      ];
    },

    chatMute() {
      const info = ctx.device();
      const muted = new Set(info.mutedChats);
      if (!ctx.chatsPaired()) return [h('p', { className: 'notice' }, 'קודם חבר את הצ\'אטים בלשונית וואטסאפ.')];
      const list = ctx.chatList();
      const names = (c) => c.name || (c.phone ? ctx.local(c.phone) : 'צ\'אט');
      const set = (next) => { native.setMutedChats(JSON.stringify([...next])); ctx.render(); };
      return [
        h('p', { className: 'notice' }, 'כבוי = לא תקבל התראה מהצ\'אט הזה. ההודעות עדיין יופיעו בלשונית וואטסאפ.'),
        list.length ? list.map((c) => item(names(c), '', toggle(!muted.has(c.id), () => {
          const next = new Set(muted);
          if (next.has(c.id)) next.delete(c.id);
          else next.add(c.id);
          set(next);
        }, names(c)))) : h('p', { className: 'muted' }, 'עוד אין צ\'אטים. הם יופיעו כאן כשיגיעו הודעות.'),
        info.mutedChats.length ? button('הדלק את כולם', () => set(new Set()), 'wide') : null,
      ];
    },

    // צ'אטים (וואטסאפ וטלגרם) שהנהג לא רוצה לראות באפליקציה בכלל, למשל הבוט ששולח לו את כל הנסיעות
    chatHide() {
      if (!ctx.chatsPaired()) return [h('p', { className: 'notice' }, 'קודם חבר את הצ\'אטים בלשונית וואטסאפ.')];
      const hidden = ctx.hiddenChats();
      const list = ctx.chatList();
      const kind = (c) => (c.telegram ? '✈️ טלגרם' : '🟢 וואטסאפ');
      const nameOf = (c) => String(c.name || (c.phone ? ctx.local(c.phone) : 'צ\'אט')).replace(/^✈️ טלגרם · /, '');
      const act = (id, name, on) => async () => {
        try {
          await ctx.hideChat(id, name, on);
          toast(on ? 'הוסתר. לא יגיע יותר לאפליקציה' : 'הוחזר. הודעות חדשות יופיעו שוב');
          ctx.render();
        } catch (err) {
          toast(err.message || 'לא הצלחתי לשמור');
        }
      };
      return [
        h('p', { className: 'notice' }, 'צ\'אט מוסתר לא מופיע באפליקציה בכלל, בלי התראות. בוואטסאפ ובטלגרם עצמם לא משתנה כלום. אם תבקש נסיעה מבוט מוסתר, השיחה על הנסיעה הזו כן תופיע.'),
        section(
          h('h2', null, `מוסתרים (${hidden.length})`),
          hidden.length
            ? hidden.map((c) => item(`${nameOf(c) || c.id}`, kind(c), button('החזר', act(c.id, c.name, false), 'chip')))
            : h('p', { className: 'muted' }, 'אין צ\'אטים מוסתרים.')),
        section(
          h('h2', null, 'להסתיר צ\'אט'),
          list.length
            ? list.map((c) => item(ctx.chatTitle(c).replace(/^✈️ טלגרם · /, ''), kind(c), button('🚫 הסתר', act(c.id, ctx.chatTitle(c), true), 'chip')))
            : h('p', { className: 'muted' }, 'עוד אין צ\'אטים. הם יופיעו כאן כשיגיעו הודעות.')),
      ];
    },

    help() {
      const guide = (title, ...lines) => h('details', { className: 'guide' }, h('summary', null, title),
        h('ol', null, lines.map((line) => h('li', null, line))));
      const group = (title, ...guides) => section(h('h2', null, title), guides);
      return [
        h('p', { className: 'notice' }, 'לחץ על נושא כדי לפתוח את המדריך.'),
        group('מתחילים',
          guide('התחלה מהירה',
            'בלשונית "חיפוש" בחר עיר או מסלול ולחץ "התחל לחפש".',
            'נסיעות מתאימות יופיעו ב"נסיעות", עם התראה וצפצוף.',
            'לחץ "ת" כדי לבקש. "לפרטי" שולח רק לסדרן.',
            'סיימת לעבוד? לחץ על המתג והאפליקציה עוברת לתפוס ולמצב שינה.'),
          guide('איך מחפשים',
            'מהעיר ובתוכה: נסיעות פנימיות וגם כאלה שיוצאות ממנה.',
            'רק פנימי: נסיעות בתוך העיר בלבד.',
            'מעיר לעיר: רק ממקום אחד לשני. אפשר כמה חיפושים ביחד.',
            'חיפוש בהקלדה: כמו בבוט, לדוגמה "פ שמש ים".',
            'כל לילה ב-02:00 החיפושים נעצרים.')),
        group('נסיעות',
          guide('בקשת נסיעה',
            '"ת" שולח בשמך בקבוצה ולסדרן, בנוסח שבחרת ב"בקשת נסיעה".',
            'השעון מוסיף זמן הגעה, או טקסט חופשי.',
            'כשהסדרן עונה "ק" או "שלך", תקבל התראה עם כפתור לצ\'אט איתו.'),
          guide('חלון נסיעה וקבוצה',
            'לחיצה על נסיעה פותחת אותה בחלון צף עם כל הפרטים והכפתורים.',
            'לחיצה על שם הקבוצה מראה את ההודעות האחרונות בה (צריך צ\'אטים מחוברים).',
            'לחיצה על טקסט ההודעה פותחת את כולו.'),
          guide('הנסיעות שלי והכנסות',
            'כל נסיעה שביקשת נשמרת ביומן. סמן "קיבלתי" ואחר כך "סיימתי" עם המחיר.',
            'אפשר להוסיף נסיעה ידנית, לערוך ולמחוק.',
            'תאריך התחלה קובע מאיזה יום נספרות ההכנסות.',
            'הכול נשמר בשרת, ולא נמחק בעדכון של האפליקציה.'),
          guide('מיקום ומרחק',
            'הפעל מיקום כדי לראות מרחק וזמן נסיעה משוער לכל נסיעה.',
            'הכפתור הירוק "מרחק אמיתי עד האיסוף" בכל נסיעה מחפש את הכתובת המדויקת ומחשב מסלול נסיעה אמיתי.',
            'אפשר להגדיר מרחק מקסימלי, ונסיעות רחוקות לא יוצגו.')),
        group('הפצת נסיעה',
          guide('איך מפיצים נסיעה',
            'בלשונית "הפצה" כותבים את הנסיעה, כמו בקבוצה. טלפון הלקוח בשדה נפרד, והוא לא מתפרסם.',
            'לוחצים "הפץ עכשיו" ובוחרים רשימה. הנסיעה יוצאת מהוואטסאפ שלך, קבוצה כל 8–15 שניות.',
            'כשמישהו עונה על הנסיעה בציטוט באחת הקבוצות, או "משיב בפרטי" עליה, השליחה לשאר נעצרת, ומקבלים התראה עם השם, הטלפון, הקבוצה ומה כתב.',
            'תשובה בלי ציטוט לא נחשבת, חוץ מ"ת 4", "ת5" או "ת פה" ממש מיד אחרי ההודעה שלך: עד דקה, ובלי אף הודעה באמצע. היא מסומנת "בלי ציטוט" ולא עוצרת. מי שכתב גם בקבוצה וגם בפרטי מגיע אליך פעם אחת. מבקשים נוספים מגיעים גם אחרי העצירה.',
            'אפשר כמה הפצות: חדשה מחכה בתור ויוצאת כשהקודמת מסתיימת. אחרי עצירה, "המשך לשאר" שולח רק לקבוצות שעוד לא קיבלו.',
            'גם בבוט בוואטסאפ: כותבים "הפץ" ואחריו הנסיעה, והכול נמצא ב"ההפצות שלי".'),
          guide('מבקשים: תן לו, ביצע, לא לקח',
            '"תן לו" שולח לו בפרטי את הנסיעה ואת טלפון הלקוח.',
            'אחר כך מסמנים "ביצע" או "לא לקח". לא לקח (הלקוח ביטל, רחוק מדי)? נותנים לאחר, או ממשיכים להפיץ.',
            'אפשר לתת גם אם כבר נתת למישהו: הקודם מסומן "לא לקח".',
            'הצ\'אט והחיוג ליד כל מבקש נפתחים כאן באפליקציה (צריך צ\'אטים מחוברים).'),
          guide('תשלום ועמלה',
            'בהגדרות > "תשלום ועמלה" (או בלשונית "הפצה") בוחרים סכום קבוע, או אחוז מהנסיעה (למשל 10%).',
            'ממלאים אמצעי תשלום: ביט, פייבוקס, העברה בנקאית או אחר. רק מה שמילאת מופיע בהודעה.',
            'באחוזים, המחיר נלקח מהנסיעה ואפשר לתקן אותו. לדוגמה: נסיעה של 50 ₪ ועמלה 10% = 5 ₪.',
            'אחרי "ביצע" לוחצים "תודה ועמלה", והוא מקבל ממך הודעה מסודרת עם כל הנסיעה, מספר הנסיעה, המחיר, העמלה ואיך לשלם.',
            'רוצה סכום אחר לנסיעה הזו? בחלון התודה בוחרים "סכום אחר" ומקלידים. בבוט: "שלח תודה <הפצה> <מבקש> עמלה 15".',
            'בלי תשלום בכלל? "🔒 סגור בלי תשלום" סוגר את הנסיעה בלי לשלוח הודעה לאף אחד.',
            'רוצה נוסח משלך? ב"נוסח ההודעה" כותבים את כל ההודעה בדיוק כמו שתרצה, עם שדות כמו {שם}, {מחיר}, {עמלה} ו-{ביט} שמתמלאים לבד. שורה עם שדה ריק לא נשלחת.'),
          guide('עריכה ומחיקה',
            'בכפתור ⋯ של כל הפצה: עריכה, הפץ שוב ומחק מהרשימה.',
            'עריכה חלה מעכשיו: הודעות שכבר נשלחו לקבוצות לא משתנות. הקבוצות שעוד לא קיבלו, ו"הפץ שוב", יקבלו את הנוסח החדש.',
            '"מחק מהרשימה" מוחק רק אצלך. שום דבר לא נמחק מהקבוצות.'),
          guide('רשימות הפצה',
            'אפשר עד 10 רשימות: "הפצה", "הפצה ב", "הפצה ג" ועד "הפצה י". בלשונית "הפצה" לוחצים על רשימה (או "רשימה חדשה") ומסמנים קבוצות.',
            'או בוואטסאפ: במסננים שמעל הצ\'אטים לוחצים ➕ > רשימה חדשה, קוראים לה "הפצה" ומוסיפים קבוצות. הבוט מתעדכן לבד ושולח אישור.',
            'כשמוחקים את הרשימה בוואטסאפ או משנים לה שם, הבוט שואל לפני שהוא מוחק אצלו.',
            'אפשר לתת לכל רשימה שם משלך (למשל "ירושלים") בראש מסך הרשימה. השם מוצג באפליקציה ובבוט, ובוואטסאפ הרשימה נשארת "הפצה", "הפצה ב" או "הפצה ג".',
            '"בחירת קבוצות" פותח את כל הקבוצות עם מתג, כמו בבחירת הקבוצות לקבלת נסיעות. דולק = ברשימה.',
            'הקבוצה העליונה ברשימה מקבלת ראשונה, והמספר ליד כל קבוצה הוא המקום שלה. לחיצה ארוכה וגרירה (או ⠿) מסדרים, ▲▼ צעד אחד, ולחיצה על קבוצה פותחת: למקום הראשון, למקום מסוים, לסוף, לרשימה אחרת, הסרה, או חסימה לקבלת נסיעות (הפרסום אליה ממשיך).',
            'כל שינוי ברשימות נשמר ב"שינויים ברשימות", ואפשר להחזיר.',
            'מהירות הפצה: עד 50 קבוצות ברשימה. רגיל הכי בטוח, מהיר או טורבו עם פחות הפסקה ויותר סיכון לחסימה. ועד 6 הפצות בשעה.'),
          guide('סדרנים מועדפים',
            'בנסיעה, לחיצה על "☆ סדרן מועדף" (בכלים של הנסיעה) מסמנת את הסדרן.',
            'מעכשיו נסיעות ממנו מגיעות עם ⭐, גם באפליקציה וגם בבוט.',
            'בבוט: "מועדף 050..." או "מועדף" בציטוט של התראה, ו"מועדפים" לרשימה.'),
          guide('חסימת סדרן או תחנה',
            'בנסיעה, "🚫 חסום סדרן" (בכלים של הנסיעה): חוסם את המספר של הסדרן, או תחנה לפי שם.',
            'מעכשיו הנסיעות שלהם לא מגיעות, לא באפליקציה ולא בוואטסאפ. אותה נסיעה מסדרן אחר כן תגיע.',
            'הרשימה וביטול: "נסיעות וסינון" > "סדרנים ותחנות חסומים".',
            'בבוט: בתפריט שמתחת להתראה "🚫 חסום את הסדרן", או "חסום סדרן 050...", "חסום תחנה <שם>", "חסומים" ו"בטל חסימה".')),
        group('התראות וקול',
          guide('הקראה קולית',
            'צפצוף ואז רק הכתובת, השכונה ולאן, למשל "ריש לקיש, רמה ד, לרמה ב".',
            'רק כשהמסך דלוק, אלא אם הדלקת "להקריא גם כשהמסך כבוי".',
            'בשיחה לא מקריא. אחרי השיחה רק הנסיעה האחרונה מהדקה האחרונה, והשאר ברשימה.',
            'אפשר לבחור פירוט, מחיר, מהירות ועוצמה ב"הקראה קולית".'),
          guide('התראות וסוללה',
            'בחר כמה שניות הנסיעה קופצת וכמה זמן היא נשארת ברשימה.',
            'כשאתה תפוס, החיבור ברקע ישן ולא צורך סוללה.',
            'בסמסונג: הגדרות > סוללה > אפליקציות שלעולם לא במצב שינה > הוסף את האפליקציה.')),
        group('חיבורים',
          guide('וואטסאפ וצ\'אטים',
            'בלשונית וואטסאפ לחץ "חבר את הצ\'אטים" ושלח את הודעת האישור מהוואטסאפ שלך.',
            'רואים 10 צ\'אטים אחרונים, בלי קבוצות. אפשר לענות ולשלוח.',
            'בצ\'אט עם סדרן שביקשת ממנו נסיעה מופיעות תשובות מהירות, למשל "אני בדרך, אגיע בעוד 7 דק\'" לפי המרחק שלך. לחיצה ממלאת את ההודעה, ושולחים בכפתור השליחה.',
            'התראות על הודעות מגיעות בלי צליל, רק כשאתה מחפש. אפשר להשתיק צ\'אטים.'),
          guide('טלגרם',
            'ב"טלגרם" שבהגדרות יש שני חיבורים: הקבוצות שלך, והבוט ששולח לך נסיעות.',
            'הקבוצות: הקלד את מספר הטלגרם (גם אם שונה מהוואטסאפ) ולחץ "שלח קוד". הקוד מגיע באפליקציית טלגרם.',
            'הבוט: לחץ "פתח את הבוט בטלגרם" ואז Start.',
            'הקבוצות והערוצים של טלגרם נמצאים ב"נסיעות וסינון" > "קבוצות וערוצים בטלגרם", ואפשר לכבות כל אחד.'),
          guide('פנייה למנהל / דיווח על תקלה',
            'בהגדרות > "פנייה למנהל / דיווח על תקלה" כותבים שאלה, בקשה או תקלה. התשובה מגיעה לכאן וגם לוואטסאפ.',
            'נסיעה לא מתאימה? בנסיעה עצמה לחץ "דיווח" וכתוב מה לא בסדר. זה מגיע לתיקון יחד עם הנסיעה.'),
          guide('קבוצות וסינון',
            'ב"נסיעות וסינון" אפשר לכבות קבוצות, להגדיר מחיר מינימום, משלוחים וסוג רכב.',
            'קבוצה מועדפת (⭐ ליד הקבוצה): כשאותה נסיעה מגיעה מכמה קבוצות, היא מגיעה אליך פעם אחת, ו"ת" נשלח בקבוצה המועדפת. בבוט: "קבוצה מועדפת 4".',
            'הסינון חל גם על מה שהבוט שולח לך בוואטסאפ.')),
        group('עזרה',
          guide('לא מגיעות נסיעות',
            'ודא שאתה פנוי ושבהתראה הקבועה כתוב "מחובר".',
            'בדוק ב"נסיעות וסינון" שלא כיבית קבוצות או סיננת יותר מדי.',
            'ודא שהוואטסאפ מקושר לבוט (כתוב בראש ההגדרות).'),
          guide('פרטיות',
            'המיקום נשאר בטלפון, חוץ מחיפוש סביבך. "מרחק אמיתי" שולח אותו לשירות מפות רק כשלוחצים.',
            'הצ\'אטים עוברים מוצפנים. הודעות הקבוצות נשמרות רק בזיכרון של השרת.')),
      ];
    },

    telegram() {
      return [telegramScreen()];
    },

    subscription: subscriptionScreen,
    week: weekScreen,
    style: styleScreen,
    support: () => supportScreen(),

    colors() {
      const PALETTE = ['#f5c542', '#ff8a00', '#e53935', '#d81b60', '#8e24aa', '#3949ab', '#1e88e5', '#229ed9',
        '#00897b', '#2e7d32', '#7cb342', '#6d4c41', '#546e7a', '#18222f', '#ffffff'];
      const ITEMS = [
        ['primary', 'כפתור ראשי', 'ת, קיבלתי, סיימתי'],
        ['secondary', 'כפתורים משניים', 'לפרטי, לא קיבלתי, שעון'],
        ['tools', 'כפתורי כלים', 'צ\'אט, Waze, הקרא, העתק'],
        ['telegram', 'נסיעות מטלגרם', 'המסגרת והכותרת של נסיעה מטלגרם'],
      ];
      const colors = ctx.pref('colors', {});
      const set = (key, value) => {
        const next = { ...ctx.pref('colors', {}) };
        if (value) next[key] = value;
        else delete next[key];
        ctx.setPref('colors', next);
        ctx.applySize();
        ctx.render();
      };
      return [
        h('div', { className: 'color-preview' },
          button('ת', () => {}, 'primary'), button('לפרטי', () => {}, 'second'),
          button(icon('chat'), () => {}, 'tool-sample', 'דוגמה לכפתור כלים'),
          h('span', { className: 'source-tag' }, '✈️ טלגרם')),
        ITEMS.map(([key, title, note]) => section(
          h('h2', null, title), h('p', { className: 'muted' }, note),
          h('div', { className: 'swatches' },
            PALETTE.map((color) => {
              const el = button('', () => set(key, color), colors[key] === color ? 'swatch selected' : 'swatch', color);
              el.style.backgroundColor = color;
              return el;
            }),
            button('ברירת מחדל', () => set(key, ''), colors[key] ? 'chip' : 'chip selected')))),
      ];
    },
  };

  // ---------- פניות למנהל: כותבים מכאן, התשובה מגיעה לכאן ולוואטסאפ ----------
  let supportData = null; // { tickets } | { error }
  let supportOpen = null; // מספר הפנייה שפתוחה, או 'new'
  let supportDraft = '';

  async function loadSupport() {
    try {
      supportData = await api('GET', '/support');
    } catch (err) {
      supportData = { error: err.status === 404 ? 'צריך לעדכן את השרת' : err.message };
    }
    if (page === 'support') ctx.render();
  }

  function adminCard() {
    const unread = ctx.me()?.support?.unread || 0;
    const avatar = h('span', { className: 'admin-avatar' }, '💬');
    avatar.setAttribute('aria-hidden', 'true');
    const card = h('div', { className: 'admin-card' },
      h('div', { className: 'admin-card-head' },
        avatar,
        h('div', null,
          h('strong', null, 'פנייה למנהל / דיווח על תקלה', unread ? h('span', { className: 'count inline' }, unread) : null),
          h('p', { className: 'muted' }, unread ? `יש ${unread === 1 ? 'תשובה חדשה' : `${unread} תשובות חדשות`} מהמנהל` : 'שאלה, בקשה או תקלה? כתוב מכאן, והתשובה תגיע לכאן ולוואטסאפ שלך'))),
      h('div', { className: 'admin-card-actions' },
        button([icon('chat'), h('span', null, unread ? 'לתשובות' : 'כתוב למנהל')],
          () => go(ctx.me()?.features?.support ? 'support' : 'report'), 'primary', 'כתוב למנהל')));
    return card;
  }

  // בקשת מחיקה מגיעה למנהל כפנייה רגילה, והוא מוחק. שום דבר לא נמחק לבד בלחיצה
  function deleteAccount() {
    sheet(
      h('h2', null, 'מחיקת החשבון והמידע'),
      h('p', null, 'נשלח למנהל בקשה למחוק את החשבון שלך: הנסיעות, הצ\'אטים ששמורים בשרת, ההגדרות והחיבורים לוואטסאפ ולטלגרם. אחרי המחיקה אי אפשר לשחזר.'),
      button('שלח בקשת מחיקה', async () => {
        await api('POST', '/support', { text: '🗑️ בקשה למחיקת החשבון וכל המידע שלי' });
        closeSheet();
        go('support');
        toast('הבקשה נשלחה למנהל');
      }, 'danger wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  const STATUS_TEXT = { open: '⏳ מחכה לתשובה', answered: '💬 נענתה', closed: '🔒 סגורה' };

  function supportComposer(id) {
    const area = h('textarea', { id: 'support-text', rows: 4, maxLength: 1500, value: supportDraft, placeholder: id ? 'כתוב עוד הודעה בפנייה הזו...' : 'שאלה, בקשה או תקלה. לדוגמה: לא מגיעות לי נסיעות מקבוצה מסוימת, או ההקראה לא עובדת' });
    area.setAttribute('aria-label', 'הודעה למנהל');
    area.oninput = () => { supportDraft = area.value; };
    return [area, button(id ? 'שלח' : 'שלח למנהל', async () => {
      const text = area.value.trim();
      if (text.length < 2) throw new Error('כתוב את ההודעה');
      const body = await api('POST', '/support', id ? { id, text } : { text });
      supportDraft = '';
      supportData = { tickets: body.tickets };
      supportOpen = body.ticket.id;
      toast(body.delivered ? `נשלח. פנייה #${body.ticket.id}` : `נשמר כפנייה #${body.ticket.id}. המנהל יראה אותה באתר`);
      ctx.render();
    }, 'primary wide')];
  }

  function supportScreen() {
    if (!supportData) return [h('p', { className: 'muted' }, 'טוען...')];
    if (supportData.error) return [h('p', { className: 'banner' }, supportData.error), button('נסה שוב', loadSupport, 'wide')];
    const tickets = supportData.tickets || [];
    const open = supportOpen && supportOpen !== 'new' ? tickets.find((t) => t.id === supportOpen) : null;
    if (open) {
      if (open.unread) {
        api('POST', '/support/seen', { id: open.id }).then(() => { open.unread = 0; ctx.load(); }).catch(() => {});
      }
      const thread = h('div', { className: 'thread support-thread' }, open.messages.map((m) => h('div', { className: m.from === 'driver' ? 'bubble out' : 'bubble in' },
        m.from === 'driver' ? null : h('div', { className: 'bubble-name' }, 'המנהל'),
        h('div', { className: 'bubble-text' }, ctx.linkText(m.text)),
        h('div', { className: 'bubble-meta' }, ctx.clock(m.at)))));
      return [
        h('p', { className: 'notice' }, `פנייה #${open.id} · ${STATUS_TEXT[open.status] || ''}`),
        thread,
        section(open.status === 'closed' ? h('p', { className: 'muted' }, 'הפנייה נסגרה. הודעה חדשה תפתח אותה שוב.') : null, supportComposer(open.id)),
        button('כל הפניות', () => { supportOpen = null; ctx.render(); }, 'link wide'),
      ];
    }
    return [
      section(h('h2', null, 'פנייה חדשה'),
        h('p', { className: 'muted' }, 'ההודעה מגיעה למנהל בוואטסאפ ובאתר, עם מספר פנייה. התשובה תגיע לכאן וגם לוואטסאפ שלך.'),
        supportComposer(null)),
      tickets.length ? section(h('h2', null, 'הפניות שלי'),
        tickets.map((t) => button([
          h('div', null,
            h('strong', null, `#${t.id} · ${t.subject}`),
            h('p', { className: 'muted' }, `${STATUS_TEXT[t.status] || ''} · ${ctx.clock(t.updatedAt)}`)),
          t.unread ? h('span', { className: 'count inline' }, t.unread) : icon('forward'),
        ], () => { supportOpen = t.id; supportDraft = ''; ctx.render(); }, 'menu-row'))) : null,
    ];
  }

  // עדכון אפליקציה זמין: שורה בולטת בראש ההגדרות
  function updateRow() {
    const update = ctx.device().store ? null : ctx.me()?.appUpdate; // גרסת החנות מתעדכנת רק מגוגל פליי
    if (!update) return null;
    return button([
      h('div', null, h('strong', null, `📲 עדכון זמין: גרסה ${update.version}`), h('p', { className: 'muted' }, 'מומלץ לעדכן. לחץ לפרטים')),
      icon('forward'),
    ], () => ctx.updateSheet(update), 'menu-row update-row');
  }

  const head = (text) => h('h3', { className: 'menu-head' }, text);

  // מה חדש בגרסאות האחרונות. נכתב עם כל שחרור (וגם ב-public/app-version.json)
  const WHATS_NEW = [
    ['2.6.1', [
      '🚕 אייקון חדש לאפליקציה',
    ]],
    ['2.6.0', [
      '🟢✈️ אותה נסיעה בטלגרם ובוואטסאפ מגיעה פעם אחת, בשני צבעים, עם כפתור "ת" לכל אחד. אפשר לכבות ב"נסיעות וסינון"',
      '⏹️ בשורה הקבועה למעלה יש כפתורים: עצירת חיפוש והשתקה',
      '👁️ השורה הקבועה מפריעה? אפשר להסתיר אותה בהגדרות > התראות, והנסיעות ימשיכו להגיע',
    ]],
    ['2.5.1', [
      '📍 חיפוש שזז איתך: מפעילים פעם אחת, והנסיעות מגיעות מהמקום שבו אתה נמצא. בחיפוש, "לפי מיקום"',
      '🔗 קישורים לחיצים: בנסיעות, בצ\'אטים ובהודעות של הקבוצה',
      '💬 קישור לוואטסאפ נפתח ישר בצ\'אט שבאפליקציה',
    ]],
    ['2.5.0', [
      ...(window.createWaLink ? ['🔗 חיבור הוואטסאפ ישר מהאפליקציה: מקבלים קוד, מדביקים בוואטסאפ, וזהו'] : []),
      '🚖 כשהבוט בוואטסאפ לא זמין האפליקציה ממשיכה לעבוד, ומופיעה הודעה קצרה במסך הראשי',
    ]],
    ['2.4.0', [
      '💾 ההגדרות שלך נשמרות לפי המספר, וחוזרות לבד גם אחרי מחיקה והתקנה: חיפושים שמורים, תשובות מוכנות, הקראה, התראות ותצוגה',
      '🔒 מדיניות פרטיות ובקשה למחיקת החשבון, בתחתית ההגדרות',
    ]],
    ['2.2.3', [
      '💰 הפצה: מסך עמלות וחובות. מי שילם ומי לא, כמה כל נהג חייב, סגירת חוב בלחיצה, תזכורת עדינה וסיכום חודשי',
      '🙋 הפצה: כפתורים ברורים ליד כל מבקש, ועדכון כשמי שקיבל ממך כותב "מ" או "ס"',
      '🎯 חיפוש לפי יעד: כפתור "לפי יעד" במסך החיפוש (כל נסיעה לעיר, לא משנה מאיפה)',
      '📍 כפתור ירוק גדול "מרחק אמיתי עד האיסוף" ישר בכל נסיעה, בלי לחפש בתפריט',
      '🔎 חיפוש הכתובת המדויקת משופר: כמה ניסוחים ושני שירותי מפות, כדי להגיע לבית ולא למרכז השכונה',
    ]],
    ['2.2.2', [
      '🔢 צ׳אט עם בוט בטלגרם: נוסף כפתור 0, ואפשר לערוך את כפתורי התשובה המהירה (הגדרות > תצוגה, או הכפתור בראש הצ׳אט)',
      '🗑 הפצה: אפשר להסיר בקשה של נהג, והוא לא יקבל ממך הודעה. "בסוף לא" עובד גם אחרי "ביצע"',
      '👥 בחירת קבוצות: רואים כמה קבוצות יש לך בוואטסאפ, והחיפוש מתעלם מאימוג׳י',
    ]],
    ['2.2.1', [
      '📋 הפצה: עד 50 קבוצות בכל רשימה',
      '👥 בבחירת קבוצות מופיעות גם קבוצות של קהילות, ו-🔇 מסמן קבוצה שרק מנהלים כותבים בה',
      '💬 בזמן הפצה הודעות בצ׳אטים מקפיצות התראה, כמו כשאתה פנוי',
    ]],
    ['2.2.0', [
      '📍 "חפש סביבי": נסיעות שהאיסוף שלהן קרוב למיקום שלך, לכל יעד',
      '🔵 אישור מהתחנה בטלגרם: כפתור כחול שפותח את הצ׳אט עם הסדרן ישר באפליקציה',
      '👤 שמות אנשי קשר מזוהים גם כשהמספר שמור בצורה אחרת בטלפון',
    ]],
    ['2.1.0', [
      '📦 תגית משלוח בולטת, ו-🐢 "נחת" במקום "מיידי" כשהסדרן כתב נחת',
      '⏳ "יש 15" ו-"15 דק" מוצגים כ"בעוד 15 דק\'", ו"בחוץ" כמיידי',
      '💬 בצ׳אט עם בוט טלגרם: כל הכפתורים של הבוט, מיקומים וקבצים במקום "קובץ"',
      '🚫 הגדרות > צ׳אטים מוסתרים: להסתיר בוט או צ׳אט מהאפליקציה לגמרי',
    ]],
    ['2.0.2', [
      '☎️ נסיעה עם "לבקש במספר הזה בלבד" או "לבקש באישי": כפתור "ת" אחד שנשלח רק למספר שבנסיעה, לא בקבוצה',
      '⭐ בלי הודעה נוספת "אותה נסיעה גם בקבוצה המועדפת": ה"ת" פשוט נשלח בקבוצה המועדפת',
      '✋ בקשת נסיעה בטלגרם מהאפליקציה: מקבלים בבוט הודעה "בקשת הנסיעה נשלחה"',
      '⏱️ זמן הגעה בטלגרם נשלח כמספר בלבד (15), כדי שבוט התחנה יבין',
      '💬 הצ׳אט עם בוט התחנה בטלגרם נפתח אחרי "ת"',
    ]],
    ['2.0.1', [
      '🔊 הקראה: אותיות השכונות נשמעות נכון (רָמָה בֵּית, גִּימֶל, דָּלֶת)',
      '🔗 נסיעה עם קישור: "בקישור" כבר לא מוצג ולא נקרא ככתובת',
      '📍 מילים כמו "במקום" או "לפי שעה" כבר לא נקראות כמקום',
      '✈️ "ת" בטלגרם: נשלח גם לסדרן בפרטי עם ציטוט, והצ\'אט נפתח בצ\'אטים',
    ]],
    ['2.0.0', [
      '🔗 נסיעה עם כפתור או קישור תפיסה (גם בטלגרם ובדף של התחנה): רק "ת" אחד, בלי "לפרטי"',
      '🔊 הקראה: אתה בוחר מה לשמוע. כותרת, שעה, "מבקש זמן הגעה", פרטי רכב ומחיר. ברירת המחדל: רק מאיפה לאיפה',
      '🔔 התראה קצרה: "פ״ש · מצפה רשפ ← רמה ד׳" ואז הפרטים',
      '✈️ צ\'אט עם בוט התחנה בטלגרם בתוך הצ\'אטים, עם כפתורי זמן מהירים וסימון כשהסדרן אישר',
      '⭐ אייקונים לכפתורי "סדרן מועדף" ו"חסום סדרן"',
    ]],
    ['1.9.14', [
      '✅ מסך פתיחה עם כל האישורים במקום אחד: התראות, סוללה, מיקום, מיקרופון, אנשי קשר וצ\'אטים. אפשר לדלג',
      '📋 חיבור הצ\'אטים: כפתור להעתקת הודעת האישור, אם וואטסאפ לא נפתח',
      '⏱️ נסיעה שכתוב בה רק "זמן" מסומנת "שלח זמן הגעה": הסדרן מחכה שתגיד לו תוך כמה זמן אתה מגיע',
      '🆕 בהגדרות: "מה חדש" בגרסאות האחרונות',
    ]],
    ['1.9.13', [
      '🔊 הקראה בקול בשני מצבים: עם פרטים או בלי פרטים, בלי מילים מיותרות',
      '🕐 זמן מוצג רק כשהסדרן כתב זמן',
      '📍 זיהוי כתובות מדויק יותר',
      '🔗 נסיעה עם קישור: כפתור אחד, "ת", שפותח את הקישור',
      '✨ טקסט הנסיעות מטלגרם נקי, בלי כוכביות',
      '🗺️ מפת רחובות אמיתית בעוד 23 ערים',
    ]],
  ];
  function whatsNew() {
    sheet(
      h('h2', null, 'מה חדש באפליקציה'),
      WHATS_NEW.map(([version, notes]) => [
        h('h3', { className: 'menu-head' }, `גרסה ${version}`),
        h('ul', { className: 'update-notes' }, notes.map((n) => h('li', null, n))),
      ]),
      button('סגור', closeSheet, 'link wide'));
  }

  // דוגמה בדיוק לפי ההגדרות הנוכחיות: מצב, כותרת, זמן, פרטים ומחיר
  const SAMPLE = { title: 'פנימי בית שמש', route: 'מנהר הירדן, רמה דלת, לרמה בית', short: 'מנהר הירדן לרמה בית', pickup: '', when: 'בשעה 8:30', whenGroup: 'time', extras: ['רכב 7 מקומות'] };
  function sampleSpeech(info) {
    const detail = info.speechMode !== 'short';
    const line = (ctx.composeSpeech && ctx.composeSpeech(SAMPLE, detail, info.speakParts || { pickup: true, time: true, extras: true })) || SAMPLE.route;
    return info.speakPrice ? `${line}. 50 שקלים` : line;
  }

  // מה עוד מוקרא חוץ ממאיפה לאיפה. כל נהג בוחר לעצמו
  const SPEECH_PARTS = [
    ['title', 'כותרת "פנימי בית שמש"', 'כבוי: "מנהר הירדן, רמה דלת, לרמה בית" בלי "פנימי בית שמש" לפני'],
    ['pickup', 'כתובת איסוף בין עירוני', '"איסוף מבן צבי" אחרי "מבית שמש לירושלים"'],
    ['time', 'שעה ותזמון', '"בשעה 8:30", "בעוד 20 דקות", "יש זמן", "מחר"'],
    ['eta', '"מבקש זמן הגעה" ו"מיידי"', 'כשהסדרן כתב "זמן" או "מיידי"'],
    ['extras', 'פרטי רכב ונסיעה', '"רכב 7 מקומות", "נהגת בלבד", "משלוח", "עם מטען"'],
  ];
  function speechPartItems(info) {
    if (!native.setSpeakPart || !info.speakParts) return [];
    return SPEECH_PARTS.map(([part, label, sub]) => item(label, sub,
      toggle(Boolean(info.speakParts[part]), () => { native.setSpeakPart(part, !info.speakParts[part]); ctx.render(); }, label)));
  }

  // ההתראות עלולות להתפספס ברקע: שורה אחת בולטת שמובילה לתיקון
  function alertsHealthRow(info) {
    if (!info.alerts) return null;
    const problem = !info.notifications ? 'ההתראות חסומות בטלפון'
      : !info.battery ? 'הגבלת סוללה עלולה להרדים את ההתראות' : '';
    if (!problem) return null;
    return button([
      h('div', null, h('strong', null, `⚠️ ${problem}`), h('p', { className: 'muted' }, 'לחץ לתיקון, כדי שלא תפספס נסיעות')),
      icon('forward'),
    ], () => (!info.notifications ? native.fixNotifications() : native.fixBattery()), 'menu-row update-row');
  }

  // הודעות פרטיות באפליקציה רק בזמן חיפוש (ברירת המחדל), או כל הזמן. נשמר בשרת
  function privateOnlySearching() {
    const me = ctx.me();
    if (!me || !('chatsAnytime' in me)) return null;
    const on = !me.chatsAnytime;
    return item('להכניס הודעות פרטיות רק בזמן חיפוש',
      on ? 'בלי חיפוש פעיל לא נכנסות הודעות פרטיות, חוץ מצ\'אט שכתבת בו ב-3 השעות האחרונות'
        : 'כבוי = כל ההודעות הפרטיות נכנסות לאפליקציה כל הזמן',
      toggle(on, async () => {
        const body = await api('POST', '/chats/settings', { anytime: on });
        me.chatsAnytime = body.chatsAnytime;
        ctx.render();
      }, 'להכניס הודעות פרטיות רק בזמן חיפוש'));
  }

  function home() {
    const me = ctx.me();
    const info = ctx.device();
    const link = (name, note) => button([
      h('div', null, h('strong', null, TITLES[name]), h('p', { className: 'muted' }, note)),
      icon('forward'),
    ], () => go(name), 'menu-row');
    return [
      h('div', { className: 'profile' },
        h('h2', null, me?.name || 'נהג'),
        h('p', { className: 'muted' }, me ? local(me.phone) : ''),
        me ? h('p', { className: me.whatsappLinked ? 'ok' : 'bad' },
          me.whatsappLinked ? 'הוואטסאפ מקושר' : 'הוואטסאפ לא מקושר') : null,
        me && !me.whatsappLinked && canLink() ? button('חבר את הוואטסאפ', () => go('whatsapp'), 'primary wide') : null),
      updateRow(),
      alertsHealthRow(info),
      head('נסיעות'),
      link('filters', 'קבוצות, מחיר, משלוחים, רכב, זמן ומילים'),
      link('claim', me?.filters ? `נשלח: ${me.filters.claimText}` : 'נוסח וזמן הגעה'),
      me?.features?.week ? link('week', `סיכום ההכנסות והנסיעות${me.weeklyOff ? '' : ' · סיכום בוואטסאפ פועל'}`) : null,
      me?.features?.publish ? button([
        h('div', null, h('strong', null, 'תשלום ועמלה'), h('p', { className: 'muted' }, 'עמלה קבועה או באחוזים, ביט, פייבוקס, העברה')),
        icon('forward'),
      ], ctx.openPayments, 'menu-row') : null,
      head('התראות וקול'),
      link('alerts', info.alerts ? 'פועלות' : 'כבויות'),
      link('speech', !info.speech ? 'כבויה'
        : `${info.alertSound === 'tok' ? 'רק "טוק" קצר' : 'פועלת'}, ${info.speakScreenOff ? 'גם כשהמסך כבוי' : 'רק כשהמסך דלוק'}`),
      link('location', info.location && info.locationAllowed ? 'פועל' : 'כבוי'),
      head('תצוגה'),
      link('display', 'מצב כהה, גודל טקסט, מרחק וזמן'),
      link('replies', (() => {
        const r = ctx.pref('replies', null);
        const n = Array.isArray(r?.own) ? r.own.length : 0;
        return [n ? `${n} תשובות` : 'בלי תשובות', r?.auto ? 'עם הצעות אוטומטיות' : ''].filter(Boolean).join(' · ');
      })()),
      link('tgKeys', ctx.tgKeys().join(' · ') || 'בלי כפתורים'),
      link('colors', 'צבע לכל כפתור ולנסיעות טלגרם'),
      ctx.chatsPaired() ? link('chatHide', (() => {
        const n = ctx.hiddenChats().length;
        return n ? `${n} מוסתרים · וואטסאפ וטלגרם` : 'בוטים וצ\'אטים שלא תראה באפליקציה';
      })()) : null,
      me?.features?.style ? link('style', 'איך נראות ההתראות והנסיעות שאתה מפיץ') : null,
      head('חיבורים וחשבון'),
      button([
        h('div', null, h('strong', null, 'אישורים לאפליקציה'), h('p', { className: 'muted' }, 'התראות, סוללה, מיקום, מיקרופון, אנשי קשר וצ\'אטים')),
        icon('forward'),
      ], ctx.openSetup, 'menu-row'),
      canLink() ? link('whatsapp', me.whatsappLinked ? 'מקושר' : 'לא מקושר. חיבור עם קוד, מהטלפון הזה') : null,
      link('telegram', ctx.me()?.telegram?.connected ? 'מחובר · קבוצות, בוט וניתוק' : 'חיבור הקבוצות והבוט מכאן'),
      me?.billing?.enabled ? link('subscription', me.billing.blocked ? `⚠️ המנוי הסתיים${info.store ? '' : '. לחידוש'}`
        : me.billing.status === 'exempt' ? 'פטור' : `${me.billing.label} עד ${me.billing.endText}${info.store ? '' : ` · ${me.billing.price} ₪ לחודש`}`) : null,
      head('עזרה'),
      link('help', 'מדריך לכל נושא'),
      adminCard(),
      info.chatKey ? button('ניתוק הצ\'אטים מהטלפון הזה', ctx.chatsOff, 'wide') : null,
      button('התנתק', ctx.logout, 'danger wide'),
      native.openPrivacy ? button('מדיניות פרטיות', () => native.openPrivacy(), 'link wide') : null,
      me?.features?.support ? button('מחיקת החשבון והמידע', deleteAccount, 'link wide') : null,
      h('p', { className: 'muted version' }, `גרסה ${info.version} · `,
        h('button', { type: 'button', className: 'link whats-new', onclick: whatsNew }, 'מה חדש')),
    ];
  }

  return {
    screen: () => (page ? pages[page]() : home()),
    title: () => TITLES[page] || 'הגדרות',
    page: () => page,
    go,
    back() {
      if (!page) return false;
      if (waLink) waLink.leave();
      // בתוך פנייה: חזרה לרשימת הפניות
      if (page === 'support' && supportOpen) {
        supportOpen = null;
        ctx.render();
        return true;
      }
      page = page === 'groups' ? 'filters' : page === 'tgGroups' ? (ctx.me()?.telegram?.connected ? 'filters' : 'telegram') : page === 'chatMute' ? 'alerts' : null;
      if (page === 'telegram') tg.loaded = false;
      if (page === null) tg.stage = 'idle';
      ctx.render();
      return true;
    },
    canLink,
    reset() {
      if (waLink) waLink.leave();
      page = null;
      lists = { wa: null, tg: null };
      reportDraft = '';
      tg = TG_FRESH();
    },
    // רענון מהשרת לא דורס שינוי שעוד נשמר
    merge(next, previous) {
      if (pendingSaves && previous?.filters) next.filters = previous.filters;
      return next;
    },
  };
};

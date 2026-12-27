// הצ'אטים הפרטיים מהוואטסאפ של הנהג. הכול עובר ב-native.secure, בערוץ המוצפן.
window.createChats = function createChats(ctx) {
  'use strict';

  const { h, icon, button, toast, closeSheet, sheet, native, secure, local, clock, savedMark } = ctx;
  const WAIT_SEC = 18;
  const RETRY_MS = 3000;

  const fresh = () => ({
    ready: false, loaded: false, connected: true, error: '',
    list: [], rev: 0, open: null, messages: [], more: false, olderLoaded: false, loadingOlder: false, filter: '',
    pairing: null, pendingRide: null, quote: null, drafts: new Map(),
  });
  let s = fresh();
  let active = false;
  let run = 0;
  let refreshing = false;
  let markingRead = false;
  let view = null;
  let parts = {};

  const reset = () => {
    run++;
    active = false;
    s = fresh();
    view = null;
    parts = {};
  };
  const paired = () => ctx.device().chatKey;

  function lost() {
    native.forgetChats();
    run++;
    s.ready = false;
    s.loaded = false;
    s.list = [];
    s.messages = [];
    s.open = null;
    update();
  }

  function apply(body) {
    const before = JSON.stringify(s.list);
    s.ready = true;
    s.loaded = true;
    s.error = '';
    s.pairing = null;
    s.rev = body.rev;
    s.connected = body.connected;
    s.list = body.chats;
    // צ'אטים שהנהג הסתיר תמיד (בשרת): לא מגיעים בכלל, ומופיעים רק בהגדרות להחזרה
    s.hiddenAlways = Array.isArray(body.hidden) ? body.hidden : [];
    lookupNames(s.list);
    if (body.chat && s.open) {
      s.open = body.chat.id; // מספר מוסתר יכול להתחלף במספר האמיתי
      // השרת שולח רק את ההודעות האחרונות. מה שכבר מוצג וישן יותר (נטען בלחיצה, או יצא מהחלון) נשאר
      const latest = body.chat.messages;
      const ids = new Set(latest.map((m) => m.id));
      const firstAt = latest[0]?.at ?? Infinity;
      s.messages = [...s.messages.filter((m) => !ids.has(m.id) && m.at <= firstAt), ...latest];
      if (!s.olderLoaded) s.more = Boolean(body.chat.more);
    }
    if (before !== JSON.stringify(s.list)) ctx.changed();
  }

  async function loop() {
    if (!active || !paired()) return;
    const mine = ++run;
    let wait = 0;
    while (active && mine === run) {
      const chat = s.open;
      try {
        const body = await secure('sync', { rev: s.rev, chat: chat || '', wait });
        if (mine !== run) return;
        const changed = body.rev !== s.rev || !wait;
        apply(body);
        wait = WAIT_SEC;
        if (s.pendingRide) {
          const ride = s.pendingRide;
          s.pendingRide = null;
          openRide(ride);
          return;
        }
        if (changed) update();
        markRead();
      } catch (err) {
        if (mine !== run) return;
        if (err.status === 410) return lost();
        wait = 0;
        if (err.status !== 425) s.error = err.message;
        update();
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
  }

  // רשימה בלבד, בשביל המונה וכפתור החיוג ללקוח במסכים האחרים
  async function refresh() {
    if (active || refreshing || !paired()) return;
    refreshing = true;
    try {
      const body = await secure('sync', { rev: 0 });
      if (!active) apply(body);
    } catch (err) {
      if (err.status === 410) lost();
    } finally {
      refreshing = false;
    }
  }

  // כשהמקלדת נפתחת, ההודעה האחרונה נשארת מעליה
  window.addEventListener('resize', () => {
    if (parts.thread) parts.thread.scrollTop = parts.thread.scrollHeight;
  });

  function setActive(on) {
    if (on === active) return;
    active = on;
    run++;
    if (!on) return;
    loop();
  }

  const current = () => s.list.find((c) => c.id === s.open);

  // צ'אט שנמחק מהרשימה: רק באפליקציה, בוואטסאפ לא נמחק כלום. חוזר כשמגיעה הודעה חדשה
  const hiddenMap = () => {
    const saved = ctx.pref('hiddenChats', {});
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
  };
  const isHidden = (chat, hidden) => Number(hidden[chat.id]) >= Number(chat.at || 0);
  const visible = () => {
    const hidden = hiddenMap();
    return s.list.filter((c) => !isHidden(c, hidden));
  };

  // הסתרה קבועה בשרת: שום הודעה מהצ'אט הזה לא מגיעה יותר לאפליקציה (גם לא התראה). on=false מחזיר
  async function hideAlways(id, name, on = true) {
    const body = await secure('hideChat', { chat: id, name, on });
    s.hiddenAlways = body.hidden || [];
    if (on) {
      s.list = s.list.filter((c) => c.id !== id);
      if (s.open === id) show(null);
    }
    s.rev = 0;
    run++;
    loop();
    update();
    ctx.changed();
  }

  function hideSheet(chat) {
    sheet(
      h('h2', null, `למחוק את ${title(chat)} מהרשימה?`),
      h('p', { className: 'muted' }, 'רק מהאפליקציה. בוואטסאפ ובטלגרם עצמם לא נמחק כלום.'),
      button('🚫 להסתיר תמיד (לא יופיע יותר)', async () => {
        closeSheet();
        try {
          await hideAlways(chat.id, title(chat));
          toast('הצ\'אט הוסתר. אפשר להחזיר בהגדרות > צ\'אטים מוסתרים');
        } catch (err) {
          toast(err.message || 'לא הצלחתי להסתיר');
        }
      }, 'dark wide'),
      h('p', { className: 'muted' }, 'או רק למחוק מהרשימה: כשתגיע הודעה חדשה הצ\'אט יחזור.'),
      button('מחק מהרשימה', () => {
        const hidden = hiddenMap();
        hidden[chat.id] = Math.max(Number(chat.at) || 0, Date.now());
        // רק צ'אטים שעדיין ברשימה, כדי שההעדפה לא תגדל בלי סוף
        const ids = new Set(s.list.map((c) => c.id));
        for (const id of Object.keys(hidden)) if (!ids.has(id)) delete hidden[id];
        ctx.setPref('hiddenChats', hidden);
        closeSheet();
        if (s.open === chat.id) show(null);
        else update();
        ctx.changed();
        toast('הצ\'אט נמחק מהרשימה');
      }, 'wide'),
      button('ביטול', closeSheet, 'link wide'));
  }
  // השם כמו באנשי הקשר בטלפון (נשאר בטלפון), ואם אין: השם שהוא קבע לעצמו בוואטסאפ
  const saved = new Map(); // 972... -> שם באנשי הקשר ('' = לא שמור)
  function lookupNames(list) {
    if (!native.contactNames || !native.contactsAllowed || !native.contactsAllowed()) return;
    const missing = [...new Set(list.map((c) => c.phone).filter((p) => p && !saved.has(p)))];
    if (!missing.length) return;
    // הטלפון עונה על עד 50 מספרים בכל קריאה: בחלקים, כדי שאף מספר לא יסומן "לא שמור" בטעות
    for (let i = 0; i < missing.length; i += 40) {
      const batch = missing.slice(i, i + 40);
      let found;
      try {
        found = JSON.parse(native.contactNames(JSON.stringify(batch))) || {};
      } catch {
        continue; // ינסה שוב בפעם הבאה
      }
      for (const phone of batch) saved.set(phone, found[phone] || '');
    }
  }
  window.onNativeContacts = () => {
    saved.clear();
    lookupNames(s.list);
    update();
    ctx.changed();
  };
  const contactsOffer = () => (native.contactsAllowed && !native.contactsAllowed() && !ctx.pref('contactsDismissed', false)
    ? h('div', { className: 'contacts-offer' },
      h('span', null, 'להציג שמות כמו באנשי הקשר שלך? השמות נשארים בטלפון.'),
      button('הצג שמות', () => native.askContacts(), 'chip'),
      button(icon('close'), () => { ctx.setPref('contactsDismissed', true); update(); }, 'plain', 'לא תודה'))
    : null);
  // צ'אט עם בוט של תחנה בטלגרם (אחרי ת על נסיעה עם קישור טלגרם)
  const isTg = (chat) => Boolean(chat?.telegram);
  const TG_NAME = /^✈️ טלגרם · /;
  const title = (chat) => (isTg(chat) ? String(chat.name || '').replace(TG_NAME, '') || chat.bot || 'בוט טלגרם' : null)
    || (chat?.phone && saved.get(chat.phone)) || chat?.name || (chat?.phone ? local(chat.phone) : 'מספר מוסתר');
  const tgTag = () => h('span', { className: 'tg-tag' }, '✈️ טלגרם');
  // שמור אצל הנהג באנשי הקשר (ואז השם בכותרת הוא השם ששמר)
  const isSaved = (chat) => Boolean(chat?.phone && saved.get(chat.phone));

  async function markRead() {
    const chat = current();
    if (!active || !chat?.unread || markingRead || document.hidden) return;
    markingRead = true;
    try {
      await secure('read', { chat: chat.id });
    } catch {
      // יסומן בפעם הבאה
    } finally {
      markingRead = false;
    }
  }

  function show(id, quote = null) {
    // יצא מהצ'אט באמצע הקלטה או השמעה: עוצרים
    if (recording && recording.chat !== id) {
      clearInterval(recording.timer);
      recording = null;
      native.cancelRecording();
    }
    if (s.open !== id) stopPlaying();
    s.open = id;
    s.quote = quote;
    s.messages = [];
    s.more = false;
    s.olderLoaded = false;
    s.loadingOlder = false;
    s.rev = 0;
    parts = {};
    ctx.layout();
    update();
    run++;
    loop();
  }

  // הודעות ישנות יותר בצ'אט הפתוח, 80 בכל לחיצה. המסך נשאר באותו מקום
  async function loadOlder() {
    const chat = s.open;
    if (!chat || s.loadingOlder) return;
    s.loadingOlder = true;
    update();
    try {
      const body = await secure('older', { chat, before: s.messages[0]?.id || '' });
      if (s.open !== chat) return;
      const ids = new Set(s.messages.map((m) => m.id));
      const thread = parts.thread;
      const height = thread ? thread.scrollHeight : 0;
      const top = thread ? thread.scrollTop : 0;
      s.messages = [...body.messages.filter((m) => !ids.has(m.id)), ...s.messages];
      s.more = Boolean(body.more);
      s.olderLoaded = true;
      s.loadingOlder = false;
      update();
      if (thread) thread.scrollTop = top + thread.scrollHeight - height;
    } catch (err) {
      if (s.open === chat) {
        s.loadingOlder = false;
        update();
      }
      toast(err.message || 'לא הצלחתי לטעון הודעות ישנות');
    }
  }

  function back() {
    if (!s.open) return false;
    show(null);
    return true;
  }

  async function openRide(ride) {
    ctx.goChats();
    if (!paired() || !s.ready) {
      s.pendingRide = ride;
      update();
      return;
    }
    run++;
    try {
      const body = await secure('open', { rideId: ride.id });
      show(body.chat); // בלי ציטוט של הנסיעה: הנהג לא ביקש
    } catch (err) {
      if (err.status === 410) {
        s.pendingRide = ride;
        return lost();
      }
      toast(err.message);
      loop();
    }
  }

  async function startPairing() {
    s.error = '';
    s.pairing = await secure('start');
    update();
    run++;
    loop();
    native.confirmInWhatsApp(s.pairing.botPhone, s.pairing.text);
  }

  function setup() {
    const ride = s.pendingRide;
    return h('div', { className: 'chat-setup' },
      h('div', { className: 'mark green' }, icon('chat')),
      h('h2', null, 'הוואטסאפ שלך, בלי הקבוצות'),
      h('p', null, '30 הצ\'אטים הפרטיים האחרונים, כולל בוטים. אפשר לקרוא, לענות ולפתוח שיחה עם הסדרן ישר מהנסיעה.'),
      s.pairing
        ? [
          h('p', { className: 'confirm-note' }, 'נשאר צעד אחד: בוואטסאפ שנפתח לוחצים "שלח", וחוזרים לכאן. ההודעה חייבת לצאת מהמספר שלך.'),
          h('p', { className: 'confirm-code' }, s.pairing.text),
          button('פתח שוב את וואטסאפ', () => native.confirmInWhatsApp(s.pairing.botPhone, s.pairing.text), 'green wide'),
          // הקישור לא נפתח? מעתיקים את ההודעה ושולחים אותה לבוט ידנית
          h('div', { className: 'confirm-manual' },
            h('p', { className: 'muted' }, s.pairing.botPhone
              ? `וואטסאפ לא נפתח? העתק את ההודעה ושלח אותה לבוט (${local(s.pairing.botPhone)}) מהוואטסאפ שלך.`
              : 'וואטסאפ לא נפתח? העתק את ההודעה ושלח אותה לבוט מהוואטסאפ שלך.'),
            button([icon('copy'), ' העתק את ההודעה'], () => {
              native.copy(s.pairing.text);
              toast('ההודעה הועתקה. הדבק אותה בצ\'אט עם הבוט ושלח.');
            }, 'wide'),
            s.pairing.botPhone ? button('פתח צ\'אט עם הבוט (בלי טקסט)', () => native.whatsapp(s.pairing.botPhone), 'wide') : null),
          button('התחל מחדש', startPairing, 'link wide'),
        ]
        : [
          h('ul', null,
            h('li', null, 'הודעות נשמרות מרגע האישור. ישנות יותר לא יופיעו.'),
            h('li', null, 'הן נשמרות בשרת הבוט, ומי שמנהל את השרת יכול טכנית לגשת אליהן.'),
            h('li', null, 'אפשר לכבות בהגדרות. ניתוק הטלפון האחרון מוחק אותן מהשרת.')),
          button('חבר את הצ\'אטים', startPairing, 'green wide'),
        ],
      ride?.contact ? button('בינתיים, פתח את הסדרן בוואטסאפ', () => native.whatsapp(ride.contact), 'wide') : null,
      s.error ? h('p', { className: 'error' }, s.error) : null);
  }

  const ticks = (status) => h('span', { className: status >= 4 ? 'ticks seen' : 'ticks' }, status >= 3 ? '✓✓' : '✓');

  function callButton(phone) {
    return button([icon('phone'), h('span', null, `חייג ללקוח ${phone}`)], () => native.dial(phone), 'call');
  }

  // ---------- תמונות, סרטונים ומדבקות ----------
  // הקובץ עובר מהשרת בחלקים בערוץ המוצפן. תמונות ומדבקות נטענות לבד, סרטון בלחיצה
  const AUTO_LOAD_BYTES = 6 * 1024 * 1024;
  const MAX_CACHED = 60;
  const media = new Map(); // chat|id -> data URL (לפי סדר שימוש)
  const loading = new Map(); // chat|id -> Promise
  const failed = new Set();
  const queue = [];
  let running = 0;
  let video = null; // { key, url } הסרטון האחרון, כדי לא להוריד שוב

  const mediaKey = (chat, message) => `${chat}|${message.id}`;

  async function fetchMedia(chat, message, progress) {
    const first = await secure('media', { chat, id: message.id, part: 0 });
    const chunks = [first.data];
    for (let part = 1; part < first.parts; part++) {
      if (progress) progress(part / first.parts);
      chunks.push((await secure('media', { chat, id: message.id, part })).data);
    }
    if (progress) progress(1);
    return { mime: first.mime || message.media.mime, chunks };
  }

  function remember(key, url) {
    media.delete(key);
    media.set(key, url);
    while (media.size > MAX_CACHED) media.delete(media.keys().next().value);
  }

  // תמונה או מדבקה: data URL. עד שתיים במקביל
  function loadPicture(chat, message) {
    const key = mediaKey(chat, message);
    if (media.has(key)) return Promise.resolve(media.get(key));
    if (!loading.has(key)) {
      const job = new Promise((resolve, reject) => {
        queue.push(async () => {
          try {
            const { mime, chunks } = await fetchMedia(chat, message);
            const url = `data:${mime};base64,${chunks.join('')}`;
            remember(key, url);
            failed.delete(key);
            resolve(url);
          } catch (err) {
            failed.add(key);
            reject(err);
          }
        });
        pump();
      });
      loading.set(key, job);
      job.catch(() => {}).finally(() => loading.delete(key));
    }
    return loading.get(key);
  }

  function pump() {
    while (running < 2 && queue.length) {
      const job = queue.shift();
      running++;
      job().finally(() => {
        running--;
        pump();
      });
    }
  }

  function showPicture(chat, message, img) {
    const key = mediaKey(chat, message);
    const holder = img.parentElement;
    const keepAtEnd = () => {
      const thread = parts.thread;
      if (thread && thread.scrollHeight - thread.scrollTop - thread.clientHeight < 200) thread.scrollTop = thread.scrollHeight;
    };
    loadPicture(chat, message).then((url) => {
      // הבועה אולי צוירה מחדש בינתיים: מעדכנים כל מה שמציג את ההודעה הזו
      for (const el of (parts.thread || document).querySelectorAll('img[data-media]')) {
        if (el.dataset.media !== key) continue;
        el.src = url;
        el.classList.remove('loading');
        el.parentElement?.classList.remove('loading', 'failed');
      }
      keepAtEnd();
    }, () => {
      for (const el of [...(parts.thread || document).querySelectorAll('img[data-media]'), img]) {
        if (el.dataset.media !== key || !el.parentElement) continue;
        el.parentElement.classList.add('failed');
        const retry = el.parentElement.querySelector('.media-retry');
        if (retry) retry.textContent = 'לא נטען. לחץ לנסות שוב';
      }
      if (holder) holder.classList.add('failed');
    });
  }

  function closeViewer() {
    document.querySelector('.media-viewer')?.remove();
  }

  function viewer(...content) {
    closeSheet();
    closeViewer();
    const close = button(icon('close'), closeViewer, 'viewer-close', 'סגור');
    const box = h('div', { className: 'overlay media-viewer' }, close, h('div', { className: 'viewer-body' }, content));
    document.body.append(box);
    return box;
  }

  function openPicture(chat, message) {
    const key = mediaKey(chat, message);
    const img = h('img', { className: 'viewer-image', alt: '' });
    let zoomed = false;
    // לחיצה מגדילה לגודל המלא (וגוללים), לחיצה נוספת מחזירה
    img.onclick = () => {
      zoomed = !zoomed;
      img.classList.toggle('zoomed', zoomed);
    };
    const note = h('p', { className: 'viewer-note' }, 'טוען...');
    viewer(img, note, message.media.caption ? h('p', { className: 'viewer-caption' }, message.media.caption) : null);
    loadPicture(chat, message).then((url) => {
      img.src = url;
      note.remove();
    }, (err) => { note.textContent = err.message; });
    if (media.has(key)) note.remove();
  }

  async function openVideo(chat, message) {
    const key = mediaKey(chat, message);
    const player = h('video', { className: 'viewer-video', controls: true, autoplay: true, playsInline: true });
    const note = h('p', { className: 'viewer-note' }, 'טוען סרטון...');
    const box = viewer(note, message.media.caption ? h('p', { className: 'viewer-caption' }, message.media.caption) : null);
    if (video?.key !== key) {
      try {
        const { mime, chunks } = await fetchMedia(chat, message, (done) => {
          note.textContent = `טוען סרטון... ${Math.round(done * 100)}%`;
        });
        const bytes = chunks.map((data) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
        if (video) URL.revokeObjectURL(video.url);
        video = { key, url: URL.createObjectURL(new Blob(bytes, { type: mime })) };
      } catch (err) {
        note.textContent = err.message;
        return;
      }
    }
    if (!box.isConnected) return; // נסגר בזמן הטעינה
    player.src = video.url;
    note.replaceWith(player);
    player.play().catch(() => {});
  }

  const duration = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

  // ---------- הודעות קוליות ----------
  // נטענת בלחיצה ומושמעת כאן, בלי הורדה. אחת בכל פעם
  const sounds = new Map(); // chat|id -> blob URL
  let playing = null; // { key, audio }

  function stopPlaying() {
    if (!playing) return;
    playing.audio.pause();
    playing.draw?.();
    playing = null;
  }

  // waveform של וואטסאפ: עד 64 ערכים 0-100 ב-base64. מכווצים ל-32 פסים
  function waveOf(wave) {
    if (!wave) return null;
    let raw;
    try {
      raw = [...atob(wave)].map((c) => Math.min(100, c.charCodeAt(0)));
    } catch {
      return null;
    }
    if (!raw.length || !raw.some((v) => v > 0)) return null;
    const count = Math.min(32, raw.length);
    return Array.from({ length: count }, (_, i) => {
      const from = Math.floor((i * raw.length) / count);
      const to = Math.max(from + 1, Math.floor(((i + 1) * raw.length) / count));
      return Math.max(...raw.slice(from, to));
    });
  }

  function audioView(message) {
    const chat = s.open;
    const info = message.media;
    const key = mediaKey(chat, message);
    const label = h('span', { className: 'voice-time' }, info.seconds ? duration(info.seconds) : '');
    const bar = h('span', { className: 'voice-fill' });
    const play = button(icon('play'), null, 'voice-play', 'השמע');
    // פסי העוצמה כמו בוואטסאפ (כשההודעה הגיעה איתם), אחרת פס התקדמות רגיל
    const levels = waveOf(info.wave);
    const bars = levels ? levels.map((v) => {
      const el = h('i');
      el.style.height = `${Math.max(12, v)}%`;
      return el;
    }) : null;
    const track = bars ? h('span', { className: 'voice-wave' }, bars) : h('span', { className: 'voice-bar' }, bar);
    const box = h('div', { className: 'voice-msg' }, play, track, label,
      h('span', { className: 'voice-kind' }, info.voice ? '🎤' : '🎵'));
    box.dataset.voice = key;
    const draw = () => {
      const audio = playing?.key === key ? playing.audio : null;
      play.replaceChildren(icon(audio && !audio.paused ? 'pause' : 'play'));
      const total = audio?.duration && Number.isFinite(audio.duration) ? audio.duration : info.seconds || 0;
      const done = audio && total ? Math.min(1, audio.currentTime / total) : 0;
      bar.style.width = `${done * 100}%`;
      if (bars) bars.forEach((el, i) => el.classList.toggle('played', done > 0 && i < Math.round(done * bars.length)));
      label.textContent = audio && audio.currentTime > 0 ? duration(audio.currentTime) : (total ? duration(total) : '');
    };
    play.onclick = async () => {
      if (playing?.key === key) {
        if (playing.audio.paused) playing.audio.play().catch(() => {});
        else playing.audio.pause();
        return draw();
      }
      stopPlaying();
      let url = sounds.get(key);
      if (!url) {
        play.disabled = true;
        label.textContent = 'טוען...';
        try {
          const { mime, chunks } = await fetchMedia(chat, message);
          const bytes = chunks.map((data) => Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
          url = URL.createObjectURL(new Blob(bytes, { type: mime }));
          sounds.set(key, url);
          while (sounds.size > 20) {
            const [oldKey, oldUrl] = sounds.entries().next().value;
            sounds.delete(oldKey);
            URL.revokeObjectURL(oldUrl);
          }
        } catch (err) {
          play.disabled = false;
          label.textContent = 'לא נטען';
          toast(err.message);
          return;
        }
        play.disabled = false;
      }
      const audio = new Audio(url);
      playing = { key, audio, draw };
      audio.ontimeupdate = draw;
      audio.onpause = draw;
      audio.onplay = draw;
      audio.onended = () => {
        if (playing?.audio === audio) playing = null;
        draw();
      };
      audio.play().catch(() => {
        toast('אי אפשר להשמיע את ההקלטה הזו');
        if (playing?.audio === audio) playing = null;
        draw();
      });
      draw();
    };
    draw();
    return box;
  }

  // ---------- הקלטה לסדרן ----------
  let recording = null; // { chat, started, timer }

  function sendOrMic() {
    if (!parts.send || !parts.mic) return;
    const empty = !parts.input?.value.trim();
    const canRecord = Boolean(native.startRecording) && !isTg(current());
    parts.send.hidden = empty && canRecord;
    parts.mic.hidden = !(empty && canRecord);
  }

  function drawRecorder() {
    if (!parts.recorder) return;
    const on = Boolean(recording && recording.chat === s.open);
    parts.recorder.hidden = !on;
    parts.composer.hidden = on;
    if (!on) return;
    const sec = Math.floor((Date.now() - recording.started) / 1000);
    if (!parts.recTime) {
      parts.recTime = h('span', { className: 'rec-time' });
      const cancel = button(icon('trash'), () => stopRecording(false), 'plain rec-cancel', 'מחק הקלטה');
      const send = button(icon('send'), () => stopRecording(true), 'send', 'שלח הקלטה');
      cancel.onmousedown = (event) => event.preventDefault();
      send.onmousedown = (event) => event.preventDefault();
      // עוצמת הקול בזמן אמת: הפס החדש נכנס מצד אחד והישנים זזים, כמו בוואטסאפ
      parts.recBars = Array.from({ length: 28 }, () => h('i'));
      parts.recorder.replaceChildren(cancel, h('span', { className: 'rec-dot' }), parts.recTime,
        h('span', { className: 'rec-wave' }, parts.recBars), send);
    }
    parts.recTime.textContent = duration(sec);
    const levels = recording.levels;
    parts.recBars.forEach((el, i) => {
      const v = levels[levels.length - parts.recBars.length + i] ?? 0;
      el.style.height = `${Math.max(8, v)}%`;
    });
  }

  function sampleLevel() {
    if (!recording) return;
    const v = Number(native.recordingLevel ? native.recordingLevel() : 0) || 0;
    recording.levels.push(v);
    if (recording.levels.length > 60) recording.levels.shift();
    drawRecorder();
  }

  function startRecording() {
    if (recording) return;
    stopPlaying();
    const result = native.startRecording();
    if (result === 'mic') {
      toast('צריך לאשר מיקרופון כדי להקליט');
      native.askMic();
      return;
    }
    if (result !== 'ok') return toast('ההקלטה לא התחילה. נסה שוב.');
    recording = { chat: s.open, started: Date.now(), levels: [], timer: setInterval(sampleLevel, 120) };
    drawRecorder();
  }

  async function stopRecording(sendIt) {
    if (!recording) return;
    const { chat, timer } = recording;
    clearInterval(timer);
    recording = null;
    drawRecorder();
    if (!sendIt) {
      native.cancelRecording();
      return toast('ההקלטה נמחקה');
    }
    try {
      const sent = await ctx.sendFile(chat, '', (done) => {
        if (done < 1) toast(`שולח הקלטה... ${Math.round(done * 100)}%`);
      }, 'voice');
      if (!sent) return toast('ההקלטה קצרה מדי');
      toast('ההקלטה נשלחה');
      if (s.open !== chat) return;
      s.rev = 0;
      update();
      run++;
      loop();
    } catch (err) {
      toast(err.message);
    }
  }

  // אישור מיקרופון חזר מהמערכת: מתחילים להקליט מיד
  window.onNativeMic = (allowed) => {
    if (allowed && s.open && parts.mic && !recording) startRecording();
  };

  function mediaView(message) {
    const chat = s.open;
    const info = message.media;
    const key = mediaKey(chat, message);
    if (info.kind === 'audio') return audioView(message);
    if (info.kind === 'video') {
      const cover = h('div', { className: 'media-video' },
        info.thumb ? h('img', { src: `data:image/jpeg;base64,${info.thumb}`, alt: '' }) : null,
        h('span', { className: 'play' }, '▶'),
        info.seconds ? h('span', { className: 'media-duration' }, duration(info.seconds)) : null);
      if (info.w && info.h) cover.style.aspectRatio = `${info.w} / ${info.h}`;
      cover.onclick = () => openVideo(chat, message);
      return cover;
    }
    // מדבקה מהסוג החדש: רק התמונה הקטנה שלה, בלי הורדה
    if (info.still) {
      return h('div', { className: `media-${info.kind}` },
        info.thumb ? h('img', { src: `data:image/png;base64,${info.thumb}`, alt: 'מדבקה' }) : h('span', null, '🙂'));
    }
    const cached = media.get(key);
    const img = h('img', { alt: info.kind === 'sticker' ? 'מדבקה' : 'תמונה' });
    img.dataset.media = key;
    if (cached) img.src = cached;
    else if (info.thumb) img.src = `data:image/jpeg;base64,${info.thumb}`;
    const holder = h('div', { className: `media-${info.kind}${cached ? '' : ' loading'}${failed.has(key) ? ' failed' : ''}` }, img);
    if (info.kind === 'image' && info.w && info.h) holder.style.aspectRatio = `${info.w} / ${info.h}`;
    if (!cached) {
      const big = (info.size || 0) > AUTO_LOAD_BYTES;
      const retry = button(big ? `לחץ להצגה (${Math.round(info.size / 1048576)}MB)` : 'לא נטען. לחץ לנסות שוב', () => {
        failed.delete(key);
        holder.classList.remove('failed');
        retry.textContent = 'טוען...';
        showPicture(chat, message, img);
      }, 'media-retry');
      holder.append(retry);
      if (big) holder.classList.add('failed'); // גדולה: רק בלחיצה
      else if (!failed.has(key)) setTimeout(() => showPicture(chat, message, img));
    }
    img.onclick = () => (info.kind === 'image' ? openPicture(chat, message) : null);
    return holder;
  }

  // תגובות אימוג'י, כמו בוואטסאפ: לחיצה ארוכה על הודעה פותחת בחירה
  const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

  async function react(message, emoji) {
    const chat = s.open;
    closeSheet();
    await secure('react', { chat, id: message.id, emoji });
    if (s.open !== chat) return;
    const target = s.messages.find((m) => m.id === message.id);
    if (target) {
      const next = { ...(target.reactions || {}) };
      if (emoji) next.me = emoji;
      else delete next.me;
      target.reactions = Object.keys(next).length ? next : undefined;
      update();
    }
  }

  function reactSheet(message) {
    if (message.text === 'ההודעה נמחקה') return;
    // בטלגרם אין כאן תגובות: רק העתקה
    if (isTg(current())) {
      if (!message.text || !native.copy) return;
      native.copy(message.text);
      toast('הועתק');
      return;
    }
    const mine = message.reactions?.me || '';
    const other = h('input', { className: 'react-other', placeholder: 'אימוג\'י אחר', maxLength: 16, autocomplete: 'off' });
    other.setAttribute('aria-label', 'אימוג\'י אחר');
    const run = (emoji) => react(message, emoji).catch((err) => toast(err.message));
    sheet(
      h('h2', null, 'תגובה להודעה'),
      h('div', { className: 'react-pick' }, REACTIONS.map((emoji) =>
        button(emoji, () => run(emoji === mine ? '' : emoji), emoji === mine ? 'react-emoji selected' : 'react-emoji', emoji === mine ? 'הסר תגובה' : `תגובה ${emoji}`))),
      h('div', { className: 'react-custom' }, other,
        button('שלח', () => (other.value.trim() ? run(other.value.trim()) : null), 'chip')),
      mine ? button(`הסר את התגובה שלי ${mine}`, () => run(''), 'link wide') : null,
      // לחיצה ארוכה פותחת את התגובות, אז העתקה מכאן
      message.text && native.copy ? button('📋 העתק את ההודעה', () => {
        native.copy(message.media ? message.media.caption || '' : message.text);
        closeSheet();
        toast('הועתק');
      }, 'link wide') : null,
      button('ביטול', closeSheet, 'link wide'));
  }

  function reactionsOf(message) {
    const r = message.reactions;
    if (!r || (!r.me && !r.them)) return null;
    const list = [...new Set([r.them, r.me].filter(Boolean))];
    // שניהם שמו אותו אימוג'י: פעם אחת עם 2, כמו בוואטסאפ
    const chip = h('button', { type: 'button', className: 'bubble-reactions' }, list.join(''), r.me && r.me === r.them ? h('span', null, '2') : null);
    chip.setAttribute('aria-label', `תגובות: ${list.join(' ')}`);
    chip.onclick = () => reactSheet(message);
    return chip;
  }

  function withReactions(el, message) {
    el.oncontextmenu = (event) => {
      event.preventDefault();
      reactSheet(message);
    };
    const chip = reactionsOf(message);
    if (!chip) return el;
    el.classList.add('has-reactions');
    el.append(chip);
    return el;
  }

  function bubble(message) {
    return withReactions(bubbleBody(message), message);
  }

  function bubbleBody(message) {
    const info = message.media;
    // מדבקה: בלי בועה, כמו בוואטסאפ
    if (info?.kind === 'sticker') {
      return h('div', { className: message.me ? 'sticker-msg out' : 'sticker-msg in' },
        mediaView(message),
        h('div', { className: 'bubble-time' }, clock(message.at), message.me ? ticks(message.status || 0) : null));
    }
    const text = info ? info.caption || '' : message.text;
    return h('div', { className: `${message.me ? 'bubble out' : 'bubble in'}${info && info.kind !== 'audio' ? ' has-media' : ''}` },
      message.quote ? h('div', { className: 'bubble-quote' }, message.quote) : null,
      info ? mediaView(message) : null,
      text ? h('div', { className: 'bubble-text' }, ctx.linkText(text)) : null,
      // הודעה מהבוט שאי אפשר להציג כאן: פתיחה ישירה בטלגרם, כדי לא לפספס
      !message.me && /^⚠️ הבוט שלח הודעה/.test(message.text || '') && current()?.bot && native.openTelegram
        ? button([icon('external'), h('span', null, ' פתח בטלגרם')], () => native.openTelegram(`https://t.me/${current().bot}`), 'call')
        : null,
      (message.phones || []).map(callButton),
      message.location
        ? button([icon('nav'), h('span', null, 'ניווט ב-Waze')],
          () => native.openPoint(message.location.lat, message.location.lng), 'call')
        : null,
      h('div', { className: 'bubble-time' }, clock(message.at), message.me ? ticks(message.status || 0) : null),
      message.buttons ? tgButtons(message) : null,
      message.wa ? approvedBox(message.wa) : null);
  }

  // הבוט שלח קישור וואטסאפ לסדרן = הסדרן אישר. הסדרן פונה בוואטסאפ, והשיחה מגיעה לצ'אטים כאן
  function approvedBox(phone) {
    const open = () => {
      const chat = s.list.find((c) => c.phone === phone);
      if (chat) show(chat.id);
      else ctx.openLink(`https://wa.me/${phone}`);
    };
    return h('div', { className: 'tg-approved' },
      h('strong', null, '🎉 הסדרן אישר לך'),
      h('span', null, 'הוא פונה אליך בוואטסאפ, והשיחה תופיע כאן בצ\'אטים'),
      button([icon('chat'), h('span', null, ' לצ\'אט עם הסדרן')], open, 'tg-approved-go'));
  }

  // קישור מכפתור של בוט: t.me בטלגרם, אחר בדפדפן (גם אפליקציית הרשת של הבוט, עם הכניסה של הנהג)
  function openTgUrl(url) {
    // קישור וואטסאפ לסדרן (wa.me) נפתח בצ'אט איתו כאן באפליקציה
    if (/^https:\/\/t\.me\//i.test(url) && native.openClaimLink) native.openClaimLink(url);
    else ctx.openLink(url);
  }
  function openBotInTelegram(note) {
    const bot = String(s.open || '').replace(/^tg:/, '');
    if (/^[A-Za-z0-9_]{3,64}$/.test(bot) && native.openTelegram) {
      native.openTelegram(`https://t.me/${bot}`);
      toast(note);
    } else toast(`${note}. פתח את הצ'אט בטלגרם.`);
  }

  // הכפתורים של בוט הטלגרם, כמו בטלגרם. נשלח רק כשהנהג לוחץ
  let pressing = false;
  function tgButtons(message) {
    return h('div', { className: 'tg-buttons' }, message.buttons.map((row) => h('div', { className: 'tg-row' },
      row.map((b) => {
        const el = button(b.k === 'u' || b.k === 'w' ? `${b.t} ↗` : b.t, async () => {
          if (pressing) return;
          // קישור / העתקה / כפתור של טלגרם בלבד: בטלפון, בלי לשלוח כלום לבוט
          if (b.k === 'u' && b.u) return openTgUrl(b.u);
          if (b.k === 'y') {
            native.copy(b.u || b.t);
            return toast('הועתק');
          }
          if (b.k === 'x') return openBotInTelegram('הכפתור הזה נפתח רק בטלגרם');
          pressing = true;
          el.classList.add('busy');
          const chat = s.open;
          try {
            const body = await secure('tgPress', { chat, id: message.id, r: b.r, c: b.c });
            if (body.url) openTgUrl(body.url);
            else if (body.copy) {
              native.copy(body.copy);
              toast('הועתק');
            } else if (body.telegram) openBotInTelegram('הכפתור הזה נפתח רק בטלגרם');
            else toast(body.answer || `נשלח: ${b.t}`);
            if (s.open === chat) {
              s.rev = 0;
              run++;
              loop();
            }
          } catch (err) {
            toast(err.message || 'הלחיצה לא נשלחה');
          } finally {
            pressing = false;
            el.classList.remove('busy');
          }
        }, 'tg-button');
        el.onmousedown = (event) => event.preventDefault();
        return el;
      }))));
  }

  // הודעות פרטיות רק בזמן חיפוש, ואין עכשיו חיפוש: שורה שמסבירה למה לא מגיע כלום
  function gateNote() {
    const me = ctx.me?.();
    if (!me || !('chatsAnytime' in me) || me.chatsAnytime || me.search?.active) return null;
    return h('p', { className: 'chat-hint' }, 'אין חיפוש פעיל, ולכן הודעות פרטיות חדשות לא מגיעות לכאן. לשינוי: הגדרות ← התראות.');
  }

  function listRows() {
    const query = s.filter.trim();
    const found = visible().filter((c) => !query || title(c).includes(query) || (c.phone && local(c.phone).includes(query)));
    if (!found.length) {
      return [h('p', { className: 'chat-empty' },
        query ? 'לא נמצא צ\'אט' : 'עוד אין הודעות. הודעות פרטיות חדשות יופיעו כאן, ואפשר לפתוח צ\'אט מכל נסיעה.'), query ? null : gateNote()].filter(Boolean);
    }
    const rows = found.map((chat) => {
      const tg = isTg(chat);
      const row = button([
      tg ? h('div', { className: 'avatar tg' }, '✈️')
        : h('div', { className: 'avatar' }, title(chat).replace(/[^א-תA-Za-z]/g, '').slice(0, 1) || icon('person')),
      h('div', { className: 'chat-body' },
        h('div', { className: 'chat-line' },
          h('span', { className: 'chat-name' }, h('strong', null, title(chat)), isSaved(chat) ? savedMark() : null, tg ? tgTag() : null),
          h('span', { className: chat.unread ? 'chat-time unread' : 'chat-time' }, clock(chat.at))),
        h('div', { className: 'chat-line' },
          h('span', { className: 'chat-preview' },
            chat.last?.me ? ticks(chat.last.status) : null,
            chat.last?.text.replace(/\n/g, ' ') || ''),
          chat.unread ? h('span', { className: 'chat-count' }, chat.unread) : null)),
      ], () => show(chat.id), tg ? 'chat-row tg' : 'chat-row');
      // לחיצה ארוכה: מחיקה מהרשימה
      row.oncontextmenu = (event) => {
        event.preventDefault();
        hideSheet(chat);
      };
      return row;
    });
    return [contactsOffer(), gateNote(), ...rows, h('p', { className: 'chat-hint' }, 'לחיצה ארוכה על צ\'אט, או 🗑 בתוך הצ\'אט, מוחקת אותו מהרשימה. רק באפליקציה.')].filter(Boolean);
  }

  function listPage() {
    const search = h('input', { id: 'chat-filter', className: 'chat-search', placeholder: 'חיפוש', value: s.filter, autocomplete: 'off' });
    search.setAttribute('aria-label', 'חיפוש צ\'אט');
    search.oninput = () => {
      s.filter = search.value;
      parts.rows.replaceChildren(...listRows());
    };
    parts.note = h('div', { className: 'chat-note' });
    parts.rows = h('div', { className: 'chat-rows' });
    return h('div', { className: 'chat-page' }, search, parts.note, parts.rows);
  }

  function threadPage() {
    const tg = isTg(current());
    parts.name = h('strong');
    parts.saved = h('span', { className: 'saved-slot' });
    parts.number = h('span');
    parts.note = h('div', { className: 'chat-note' });
    parts.customer = h('div', { className: 'customer-bar' });
    parts.thread = h('div', { className: 'thread' });
    parts.quote = h('div', { className: 'reply-quote' });
    parts.smart = h('div', { className: 'quick-replies' });

    const input = h('textarea', { id: 'message', rows: 1, placeholder: 'הודעה', maxLength: 4000, value: s.drafts.get(s.open) || '' });
    input.setAttribute('aria-label', 'הודעה');
    const grow = () => {
      input.style.height = 'auto';
      input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
    };
    input.oninput = () => {
      s.drafts.set(s.open, input.value);
      grow();
      parts.smart.hidden = Boolean(input.value.trim());
      sendOrMic();
    };
    parts.input = input;
    parts.grow = grow;
    async function sendText(text, fromBox) {
      const chat = s.open;
      await secure('send', { chat, text, rideId: s.quote?.rideId });
      if (fromBox) s.drafts.delete(chat);
      if (s.open !== chat) return;
      if (fromBox && input.value.trim() === text) input.value = '';
      grow();
      sendOrMic();
      s.quote = null;
      s.rev = 0;
      update();
      run++;
      loop();
    }
    const send = button(icon('send'), async () => {
      const text = input.value.trim();
      if (text) await sendText(text, true);
    }, 'send', 'שלח');
    // לחיצה על שלח לא סוגרת את המקלדת
    send.onmousedown = (event) => event.preventDefault();

    // 📎 צילום במצלמה, או תמונה / סרטון / קובץ מהטלפון. מה שכתוב בתיבה יוצא ככיתוב
    async function sendFrom(source) {
      closeSheet();
      const chat = s.open;
      const caption = input.value.trim();
      const sent = await ctx.sendFile(chat, caption, (done) => {
        if (done < 1) toast(`שולח... ${Math.round(done * 100)}%`);
      }, source);
      if (!sent) return; // בוטל
      toast(source === 'file' ? 'הקובץ נשלח' : source === 'video' ? 'הסרטון נשלח' : 'התמונה נשלחה');
      if (caption && input.value.trim() === caption) {
        input.value = '';
        s.drafts.delete(chat);
        grow();
        sendOrMic();
      }
      if (s.open !== chat) return;
      s.rev = 0;
      update();
      run++;
      loop();
    }
    const attach = button(icon('clip'), () => sheet(
      h('h2', null, 'שליחה לסדרן'),
      h('div', { className: 'attach-menu' },
        button([h('span', { className: 'attach-icon' }, '📷'), h('span', null, 'צלם תמונה')], () => sendFrom('photo').catch((err) => toast(err.message)), 'attach-choice'),
        button([h('span', { className: 'attach-icon' }, '🎥'), h('span', null, 'צלם סרטון')], () => sendFrom('video').catch((err) => toast(err.message)), 'attach-choice'),
        button([h('span', { className: 'attach-icon' }, '🖼️'), h('span', null, 'תמונה, סרטון או קובץ מהטלפון')], () => sendFrom('file').catch((err) => toast(err.message)), 'attach-choice')),
      button('ביטול', closeSheet, 'link wide')), 'attach', 'צלם או צרף קובץ');
    attach.onmousedown = (event) => event.preventDefault();

    // 🎤 הודעה קולית: לחיצה מתחילה להקליט, ואז שלח או מחק
    const mic = button(icon('mic'), () => startRecording(), 'send mic', 'הקלט הודעה קולית');
    mic.onmousedown = (event) => event.preventDefault();
    parts.mic = mic;
    parts.send = send;
    // בטלגרם: טקסט בלבד, יוצא מהטלגרם של הנהג
    parts.composer = h('div', { className: 'composer' }, input, tg ? null : attach, send, mic);
    parts.recorder = h('div', { className: 'recorder', hidden: true });

    // ק / ס / מ: נשלח בלחיצה אחת, מהוואטסאפ של הנהג
    // הכפתור מראה אות ומשמעות, ונשלחת רק האות
    const quick = (letter, text, after) => {
      const el = button([h('b', null, letter), h('span', null, text)], async () => {
        await sendText(letter, false);
        toast(`נשלח: ${letter}`);
        if (after) after();
      }, 'quick-key', text);
      el.onmousedown = (event) => event.preventDefault();
      return el;
    };
    // טלגרם: תשובה לבוט בלחיצה אחת. נשלח רק כשהנהג לוחץ
    // הנהג עורך את הכפתורים בהגדרות: מה שכתוב על הכפתור הוא בדיוק מה שנשלח
    const etaKey = (text) => {
      // מספר: לבוט נשלח רק המספר (בוטים של תחנות מבינים מספר, לא "דקות"), ועל הכפתור כתוב גם דק'
      const minutes = /^\d{1,3}$/.test(text);
      const el = button(minutes ? [h('b', null, text), h('span', null, 'דק\'')] : h('span', { className: 'tg-key-text' }, text), async () => {
        try {
          await sendText(text, false);
          toast(`נשלח: ${text}`);
        } catch (err) {
          toast(err.message || 'לא נשלח');
        }
      }, minutes ? 'quick-key eta' : 'quick-key eta text', text);
      el.onmousedown = (event) => event.preventDefault();
      return el;
    };
    const etaKeys = h('div', { className: 'quick-keys tg-eta' });
    // נבנה מחדש רק כשהנהג שינה את הכפתורים בהגדרות (הצ'אט נשאר פתוח ברקע)
    parts.drawTgKeys = () => {
      const keys = ctx.tgKeys();
      const sig = JSON.stringify(keys);
      if (etaKeys.dataset.sig === sig) return;
      etaKeys.dataset.sig = sig;
      etaKeys.replaceChildren(...keys.map(etaKey));
    };
    if (tg) parts.drawTgKeys();
    // הסדר שביקשו: ק, מ, ס
    const quickKeys = h('div', { className: 'quick-keys' },
      quick('ק', 'קיבלתי'),
      // יש מספר של לקוח בצ'אט: פותח גם את החייגן (בלי להתקשר לבד)
      quick('מ', 'מתקשר ללקוח', () => {
        const phone = current()?.customer?.phone;
        if (phone) native.dial(phone);
      }),
      quick('ס', 'סגרתי עם הלקוח'));

    if (tg) input.placeholder = current()?.tgUser ? 'הודעה בטלגרם' : 'תשובה לבוט (למשל זמן הגעה)';
    return h('div', { className: tg ? 'chat-page tg' : 'chat-page' },
      h('div', { className: tg ? 'thread-head tg' : 'thread-head' },
        button(icon('back'), back, 'plain', 'חזרה'),
        tg ? h('div', { className: 'avatar small tg' }, '✈️') : h('div', { className: 'avatar small' }, icon('person')),
        h('div', { className: 'thread-title' }, h('div', { className: 'thread-name' }, parts.name, parts.saved), parts.number),
        // סדרן (אדם) בטלגרם: אין קישור t.me לפי מזהה, ולכן בלי כפתור
        // בוט: עריכת כפתורי התשובה המהירה (0, 3, 5...)
        tg && current()?.bot ? button(icon('sliders'), () => ctx.openSettings('tgKeys'), 'plain', 'עריכת כפתורי התשובה') : null,
        tg ? (current()?.bot ? button(icon('external'), () => {
          const bot = current()?.bot;
          if (bot && native.openTelegram) native.openTelegram(`https://t.me/${bot}`);
        }, 'plain', 'פתח בטלגרם') : null) : button(icon('external'), () => {
          const phone = current()?.phone;
          if (phone) native.whatsapp(phone);
          else toast('המספר מוסתר, אי אפשר לפתוח בוואטסאפ');
        }, 'plain', 'פתח בוואטסאפ'),
        button(icon('trash'), () => {
          const chat = current();
          if (chat) hideSheet(chat);
        }, 'plain', 'מחק מהרשימה')),
      parts.note, parts.customer, parts.thread, parts.smart, parts.quote, tg ? etaKeys : quickKeys,
      parts.recorder, parts.composer);
  }

  function update() {
    if (!view) return;
    const page = !paired() || (!s.ready && s.pairing)
      ? 'setup'
      : !s.ready ? 'loading' : s.open ? `thread:${s.open}:${isTg(current()) ? 'tg' : ''}` : 'list';

    if (page === 'setup') {
      parts = {};
      view.replaceChildren(setup());
      return;
    }
    if (page === 'loading') {
      parts = {};
      view.replaceChildren(h('div', { className: 'chat-empty' },
        h('p', null, s.error || 'מתחבר לצ\'אטים...'),
        button('התחבר מחדש', startPairing, 'wide')));
      return;
    }
    if (parts.page !== page) {
      parts = { page };
      view.replaceChildren(s.open ? threadPage() : listPage());
      if (s.open) {
        sendOrMic();
        drawRecorder();
      }
    }

    parts.note.textContent = s.error || (s.connected || isTg(current()) ? '' : 'הוואטסאפ שלך לא מחובר לבוט כרגע');
    if (!s.open) {
      parts.rows.replaceChildren(...listRows());
      return;
    }

    const chat = current();
    if (isTg(chat) && parts.drawTgKeys) parts.drawTgKeys();
    parts.name.textContent = title(chat);
    parts.saved.replaceChildren(...(isSaved(chat) ? [savedMark()] : []));
    parts.number.textContent = isTg(chat) ? (chat.tgUser ? 'טלגרם · בפרטי' : 'טלגרם · בוט התחנה') : chat?.phone ? local(chat.phone) : '';
    parts.customer.replaceChildren(...(chat?.customer ? [callButton(chat.customer.phone)] : []));
    parts.quote.replaceChildren(...(s.quote
      ? [h('span', null, `בתגובה לנסיעה: ${s.quote.text}`), button(icon('close'), () => { s.quote = null; update(); }, 'plain', 'בטל ציטוט')]
      : []));

    const signature = JSON.stringify([s.more, s.loadingOlder, s.messages]);
    if (parts.signature === signature) return;
    drawSmart(chat);
    const thread = parts.thread;
    const first = !parts.hadMessages;
    const atEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80;
    parts.signature = signature;
    parts.hadMessages = s.messages.length > 0;
    const olderButton = s.more
      ? button(s.loadingOlder ? 'טוען...' : '⬆ הודעות ישנות יותר', loadOlder, 'chip older-messages')
      : null;
    thread.replaceChildren(...(s.messages.length
      ? [olderButton, ...s.messages.map(bubble)].filter(Boolean)
      : [h('p', { className: 'bubble-system' }, isTg(chat) ? 'כתוב הודעה. היא תישלח מהטלגרם שלך.' : 'כתוב הודעה. היא תישלח מהוואטסאפ שלך.')]));
    if (first || atEnd) thread.scrollTop = thread.scrollHeight;
  }

  // תשובות מהירות לסדרן של נסיעה שביקשת: לפי מצב הנסיעה, המרחק ומה שהסדרן כתב אחרון.
  // לחיצה רק ממלאת את התיבה. שולחים בכפתור השליחה, כדי ששום דבר לא ייצא בטעות
  function smartReplies(chat) {
    const ride = ctx.rideForChat(chat?.phone);
    if (!ride) return [];
    const eta = ctx.etaFor(ride);
    const lastIn = [...s.messages].reverse().find((m) => !m.me)?.text || '';
    const onTheWay = eta ? `אני בדרך, אגיע בעוד ${eta} דק'` : 'אני בדרך';
    const list = [];
    if (/כמה זמן|תוך כמה|מתי|איפה אתה|עוד כמה/.test(lastIn)) list.push(onTheWay);
    if (ride.status === 'requested') list.push(eta ? `יכול להגיע בעוד ${eta} דק'` : 'אני זמין, הנסיעה עדיין רלוונטית?');
    else list.push(onTheWay);
    if (!chat.customer) list.push('אפשר את הטלפון של הלקוח?');
    if (ride.pickup?.approx || !ride.pickup) list.push('מה הכתובת המדויקת?');
    if (ride.status === 'got') list.push('הגעתי, מחכה למטה');
    list.push('תודה! 🙏');
    return [...new Set(list)].slice(0, 4);
  }

  // מה שהנהג בנה בהגדרות, ואם הפעיל: גם הצעות לפי הנסיעה. ברירת מחדל: כלום
  const repliesPref = () => {
    const saved = ctx.pref('replies', null);
    return { auto: Boolean(saved?.auto), own: Array.isArray(saved?.own) ? saved.own.filter((t) => typeof t === 'string' && t.trim()) : [] };
  };
  function drawSmart(chat) {
    if (!parts.smart) return;
    const pick = repliesPref();
    const list = [...new Set([...pick.own, ...(pick.auto ? smartReplies(chat) : [])])].slice(0, 8);
    parts.smart.replaceChildren(...list.map((text) => button(text, () => {
      parts.input.value = text;
      s.drafts.set(s.open, text);
      parts.grow();
      parts.smart.hidden = true;
      sendOrMic(); // יש טקסט: כפתור השליחה במקום המיקרופון
      parts.input.focus();
    }, 'chip')));
    parts.smart.hidden = Boolean(parts.input?.value.trim());
  }

  function screen() {
    if (!view) {
      view = h('div', { className: 'chats' });
      parts = {};
    }
    update();
    return view;
  }

  function confirmOff() {
    sheet(
      h('h2', null, 'לנתק את הצ\'אטים מהטלפון הזה?'),
      h('p', { className: 'muted' }, 'אם זה הטלפון המחובר האחרון, ההודעות יימחקו מהשרת. בוואטסאפ עצמו לא נמחק כלום.'),
      button('נתק', async () => {
        try {
          await secure('off');
        } catch (err) {
          if (err.status !== 410 && err.status !== 425) throw err;
          native.forgetChats();
        }
        reset();
        closeSheet();
        ctx.render();
      }, 'dark wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  // קישור וואטסאפ: הצ'אט עם המספר כאן, גם אם עוד לא הייתה שיחה. הטקסט של הקישור מחכה בתיבה, והנהג שולח.
  // false = אי אפשר כאן (הצ'אטים לא מחוברים, או תקלה), ואז הקישור נפתח בוואטסאפ
  async function openPhone(phone, text = '') {
    if (!paired()) return false;
    let id = s.list.find((c) => c.phone === phone)?.id;
    if (!id) {
      try {
        id = (await secure('openPhone', { phone })).chat;
      } catch (err) {
        if (err.status === 410) lost();
        return false;
      }
    }
    closeSheet();
    ctx.goChats();
    if (text) s.drafts.set(id, text);
    show(id);
    return true;
  }

  // מספר שהסדרן שלח אחרי שביקשת את הנסיעה
  function customerFor(ride) {
    if (!ride.contact || !['requested', 'got'].includes(ride.status)) return null;
    const chat = s.list.find((c) => c.phone === ride.contact);
    return chat?.customer && chat.customer.at >= (ride.requestedAt || ride.at) - 60000 ? chat.customer.phone : null;
  }

  return {
    screen, update, setActive, refresh, openRide, openPhone, back, reset, confirmOff, customerFor,
    // מהתראה על הודעה חדשה
    // צ'אט באפליקציה עם מי שביקש נסיעה שהפצת
    async openPerson(jobId, n) {
      ctx.goChats();
      if (!paired() || !s.ready) {
        update();
        toast('חבר את הצ\'אטים כדי לדבר איתו מהאפליקציה');
        return;
      }
      run++;
      const body = await secure('openPerson', { jobId, n });
      show(body.chat);
    },
    openChat(id) {
      ctx.goChats();
      if (id && paired() && s.ready) show(id);
    },
    isOpen: () => Boolean(s.open && s.ready),
    unread: () => visible().filter((c) => c.unread).length,
    list: () => visible(),
    // להגדרות: הצ'אטים שהוסתרו תמיד, והסתרה / החזרה
    hiddenAlways: () => s.hiddenAlways || [],
    hideAlways: (id, name, on) => hideAlways(id, name, on),
    chatTitle: (chat) => title(chat),
    isPaired: () => paired(),
    // ממסך הפתיחה: מתחילים את החיבור ישר
    async startPairing() {
      try {
        await startPairing();
      } catch (err) {
        s.error = err.message;
        update();
      }
    },
  };
};

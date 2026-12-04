// הצ'אטים הפרטיים מהוואטסאפ של הנהג. הכול עובר ב-native.secure, בערוץ המוצפן.
window.createChats = function createChats(ctx) {
  'use strict';

  const { h, icon, button, toast, closeSheet, sheet, native, secure, local, clock } = ctx;
  const WAIT_SEC = 18;
  const RETRY_MS = 3000;

  const fresh = () => ({
    ready: false, loaded: false, connected: true, error: '',
    list: [], rev: 0, open: null, messages: [], filter: '',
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
    lookupNames(s.list);
    if (body.chat && s.open) {
      s.open = body.chat.id; // מספר מוסתר יכול להתחלף במספר האמיתי
      s.messages = body.chat.messages;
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

  function hideSheet(chat) {
    sheet(
      h('h2', null, `למחוק את ${title(chat)} מהרשימה?`),
      h('p', { className: 'muted' }, 'רק מהאפליקציה. בוואטסאפ עצמו לא נמחק כלום. כשתגיע הודעה חדשה הצ\'אט יחזור.'),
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
      }, 'dark wide'),
      button('ביטול', closeSheet, 'link wide'));
  }
  // השם כמו באנשי הקשר בטלפון (נשאר בטלפון), ואם אין: השם שהוא קבע לעצמו בוואטסאפ
  const saved = new Map(); // 972... -> שם באנשי הקשר ('' = לא שמור)
  function lookupNames(list) {
    if (!native.contactNames || !native.contactsAllowed || !native.contactsAllowed()) return;
    const missing = [...new Set(list.map((c) => c.phone).filter((p) => p && !saved.has(p)))];
    if (!missing.length) return;
    let found = {};
    try {
      found = JSON.parse(native.contactNames(JSON.stringify(missing))) || {};
    } catch {
      found = {};
    }
    for (const phone of missing) saved.set(phone, found[phone] || '');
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
  const title = (chat) => (chat?.phone && saved.get(chat.phone)) || chat?.name || (chat?.phone ? local(chat.phone) : 'מספר מוסתר');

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
    s.open = id;
    s.quote = quote;
    s.messages = [];
    s.rev = 0;
    parts = {};
    ctx.layout();
    update();
    run++;
    loop();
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
      show(body.chat, { rideId: ride.id, text: ride.text });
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
      h('p', null, '10 הצ\'אטים הפרטיים האחרונים, כולל בוטים. אפשר לקרוא, לענות ולפתוח שיחה עם הסדרן ישר מהנסיעה.'),
      s.pairing
        ? [
          h('p', { className: 'confirm-note' }, 'נשאר צעד אחד: בוואטסאפ שנפתח לוחצים "שלח", וחוזרים לכאן. ההודעה חייבת לצאת מהמספר שלך.'),
          h('p', { className: 'confirm-code' }, s.pairing.text),
          button('פתח שוב את וואטסאפ', () => native.confirmInWhatsApp(s.pairing.botPhone, s.pairing.text), 'green wide'),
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

  const duration = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

  function mediaView(message) {
    const chat = s.open;
    const info = message.media;
    const key = mediaKey(chat, message);
    if (info.kind === 'video') {
      const cover = h('div', { className: 'media-video' },
        info.thumb ? h('img', { src: `data:image/jpeg;base64,${info.thumb}`, alt: '' }) : null,
        h('span', { className: 'play' }, '▶'),
        info.seconds ? h('span', { className: 'media-duration' }, duration(info.seconds)) : null);
      if (info.w && info.h) cover.style.aspectRatio = `${info.w} / ${info.h}`;
      cover.onclick = () => openVideo(chat, message);
      return cover;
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

  function bubble(message) {
    const info = message.media;
    // מדבקה: בלי בועה, כמו בוואטסאפ
    if (info?.kind === 'sticker') {
      return h('div', { className: message.me ? 'sticker-msg out' : 'sticker-msg in' },
        mediaView(message),
        h('div', { className: 'bubble-time' }, clock(message.at), message.me ? ticks(message.status || 0) : null));
    }
    const text = info ? info.caption || '' : message.text;
    return h('div', { className: `${message.me ? 'bubble out' : 'bubble in'}${info ? ' has-media' : ''}` },
      message.quote ? h('div', { className: 'bubble-quote' }, message.quote) : null,
      info ? mediaView(message) : null,
      text ? h('div', { className: 'bubble-text' }, text) : null,
      (message.phones || []).map(callButton),
      message.location
        ? button([icon('nav'), h('span', null, 'ניווט ב-Waze')],
          () => native.openPoint(message.location.lat, message.location.lng), 'call')
        : null,
      h('div', { className: 'bubble-time' }, clock(message.at), message.me ? ticks(message.status || 0) : null));
  }

  function listRows() {
    const query = s.filter.trim();
    const found = visible().filter((c) => !query || title(c).includes(query) || (c.phone && local(c.phone).includes(query)));
    if (!found.length) {
      return [h('p', { className: 'chat-empty' },
        query ? 'לא נמצא צ\'אט' : 'עוד אין הודעות. הודעות פרטיות חדשות יופיעו כאן, ואפשר לפתוח צ\'אט מכל נסיעה.')];
    }
    const rows = found.map((chat) => {
      const row = button([
      h('div', { className: 'avatar' }, title(chat).replace(/[^א-תA-Za-z]/g, '').slice(0, 1) || icon('person')),
      h('div', { className: 'chat-body' },
        h('div', { className: 'chat-line' },
          h('strong', null, title(chat)),
          h('span', { className: chat.unread ? 'chat-time unread' : 'chat-time' }, clock(chat.at))),
        h('div', { className: 'chat-line' },
          h('span', { className: 'chat-preview' },
            chat.last?.me ? ticks(chat.last.status) : null,
            chat.last?.text.replace(/\n/g, ' ') || ''),
          chat.unread ? h('span', { className: 'chat-count' }, chat.unread) : null)),
      ], () => show(chat.id), 'chat-row');
      // לחיצה ארוכה: מחיקה מהרשימה
      row.oncontextmenu = (event) => {
        event.preventDefault();
        hideSheet(chat);
      };
      return row;
    });
    return [contactsOffer(), ...rows, h('p', { className: 'chat-hint' }, 'לחיצה ארוכה על צ\'אט, או 🗑 בתוך הצ\'אט, מוחקת אותו מהרשימה. רק באפליקציה.')].filter(Boolean);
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
    parts.name = h('strong');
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

    // 📎 תמונה, סרטון או קובץ מהטלפון. מה שכתוב בתיבה יוצא ככיתוב
    const attach = button(icon('clip'), async () => {
      const chat = s.open;
      const caption = input.value.trim();
      const sent = await ctx.sendFile(chat, caption, (done) => {
        if (done < 1) toast(`שולח קובץ... ${Math.round(done * 100)}%`);
      });
      if (!sent) return; // בוטל
      toast('הקובץ נשלח');
      if (caption && input.value.trim() === caption) {
        input.value = '';
        s.drafts.delete(chat);
        grow();
      }
      if (s.open !== chat) return;
      s.rev = 0;
      update();
      run++;
      loop();
    }, 'attach', 'צרף תמונה, סרטון או קובץ');
    attach.onmousedown = (event) => event.preventDefault();

    // ק / ס / מ: נשלח בלחיצה אחת, מהוואטסאפ של הנהג
    const quick = (letter, text, after) => {
      const el = button([h('b', null, letter), h('span', null, text)], async () => {
        await sendText(text, false);
        toast(`נשלח: ${text}`);
        if (after) after();
      }, 'quick-key', text);
      el.onmousedown = (event) => event.preventDefault();
      return el;
    };
    // הסדר שביקשו: ק, מ, ס
    const quickKeys = h('div', { className: 'quick-keys' },
      quick('ק', 'קיבלתי'),
      // יש מספר של לקוח בצ'אט: פותח גם את החייגן (בלי להתקשר לבד)
      quick('מ', 'מתקשר ללקוח', () => {
        const phone = current()?.customer?.phone;
        if (phone) native.dial(phone);
      }),
      quick('ס', 'סגרתי עם הלקוח'));

    return h('div', { className: 'chat-page' },
      h('div', { className: 'thread-head' },
        button(icon('back'), back, 'plain', 'חזרה'),
        h('div', { className: 'avatar small' }, icon('person')),
        h('div', { className: 'thread-title' }, parts.name, parts.number),
        button(icon('external'), () => {
          const phone = current()?.phone;
          if (phone) native.whatsapp(phone);
          else toast('המספר מוסתר, אי אפשר לפתוח בוואטסאפ');
        }, 'plain', 'פתח בוואטסאפ'),
        button(icon('trash'), () => {
          const chat = current();
          if (chat) hideSheet(chat);
        }, 'plain', 'מחק מהרשימה')),
      parts.note, parts.customer, parts.thread, parts.smart, parts.quote, quickKeys,
      h('div', { className: 'composer' }, input, attach, send));
  }

  function update() {
    if (!view) return;
    const page = !paired() || (!s.ready && s.pairing)
      ? 'setup'
      : !s.ready ? 'loading' : s.open ? `thread:${s.open}` : 'list';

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
    }

    parts.note.textContent = s.error || (s.connected ? '' : 'הוואטסאפ שלך לא מחובר לבוט כרגע');
    if (!s.open) {
      parts.rows.replaceChildren(...listRows());
      return;
    }

    const chat = current();
    parts.name.textContent = title(chat);
    parts.number.textContent = chat?.phone ? local(chat.phone) : '';
    parts.customer.replaceChildren(...(chat?.customer ? [callButton(chat.customer.phone)] : []));
    parts.quote.replaceChildren(...(s.quote
      ? [h('span', null, `בתגובה לנסיעה: ${s.quote.text}`), button(icon('close'), () => { s.quote = null; update(); }, 'plain', 'בטל ציטוט')]
      : []));

    const signature = JSON.stringify(s.messages);
    if (parts.signature === signature) return;
    drawSmart(chat);
    const thread = parts.thread;
    const first = parts.signature === undefined || parts.signature === '[]';
    const atEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80;
    parts.signature = signature;
    thread.replaceChildren(...(s.messages.length
      ? s.messages.map(bubble)
      : [h('p', { className: 'bubble-system' }, 'כתוב הודעה. היא תישלח מהוואטסאפ שלך.')]));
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

  function drawSmart(chat) {
    if (!parts.smart) return;
    parts.smart.replaceChildren(...smartReplies(chat).map((text) => button(text, () => {
      parts.input.value = text;
      s.drafts.set(s.open, text);
      parts.grow();
      parts.smart.hidden = true;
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

  // מספר שהסדרן שלח אחרי שביקשת את הנסיעה
  function customerFor(ride) {
    if (!ride.contact || !['requested', 'got'].includes(ride.status)) return null;
    const chat = s.list.find((c) => c.phone === ride.contact);
    return chat?.customer && chat.customer.at >= (ride.requestedAt || ride.at) - 60000 ? chat.customer.phone : null;
  }

  return {
    screen, update, setActive, refresh, openRide, back, reset, confirmOff, customerFor,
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
    isPaired: () => paired(),
  };
};

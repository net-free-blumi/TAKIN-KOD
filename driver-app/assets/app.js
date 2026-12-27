// חיפוש שם קבוצה: בלי אימוג'י, ניקוד, פרחים ותווים נסתרים, כדי ש"שחור" ימצא את "🏵️שחור לבן🏵️"
window.searchKey = (text) => String(text || '').normalize('NFKC').replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
window.nameMatches = (name, q) => window.searchKey(name).includes(window.searchKey(q));
(() => {
  'use strict';

  const native = window.Native;
  const pending = new Map();
  let nextId = 0;

  const TABS = [
    ['rides', 'נסיעות', 'car'],
    ['search', 'חיפוש', 'search'],
    ['publish', 'הפצה', 'send'],
    ['chats', 'וואטסאפ', 'chat'],
    ['settings', 'הגדרות', 'sliders'],
  ];
  const STATUS = { requested: 'הבקשה נשלחה, ממתין לסדרן', got: 'קיבלתי', done: 'בוצעה', missed: 'לא קיבלתי' };
  const MODES = [['city_all', 'מהעיר ובתוכה'], ['internal', 'רק פנימי'], ['route', 'מעיר לעיר'], ['to', 'לפי יעד'], ['near', 'לפי מיקום']];
  // חיפוש לפי מיקום: כל נסיעה שיוצאת ברדיוס, לא משנה לאן
  const NEAR_RADII = [3, 5, 10, 15, 20];

  // הערים שהבוט מזהה בפקודת חיפוש (CITY_ALIAS_MAP ב-matcher.js), הנפוצות קודם
  const CITIES = [
    'בית שמש', 'ירושלים', 'בני ברק', 'מודיעין עילית', 'ביתר עילית', 'אלעד', 'אשדוד', 'תל אביב', 'נתב"ג',
    'פתח תקווה', 'גבעת זאב', 'טלזסטון', 'קריית גת', 'ראשון לציון', 'רחובות', 'חולון', 'בת ים', 'לוד', 'רמלה',
    'כפר סבא', 'חיפה', 'טבריה', 'צפת', 'מירון', 'עפולה', 'רכסים', 'נתיבות', 'קוממיות', 'יסודות', 'כפר קאסם',
    'נווה דניאל', 'בית חנן', 'עין כרם', 'בית חלקיה', 'חזון יחזקאל',
  ];
  // השם המלא לא מזוהה בבוט, רק הכתיב הזה
  const COMMAND_NAME = { 'קריית גת': 'קרית גת', 'נתב"ג': 'נתבג' };
  const DEFAULT_SAVED = [
    { mode: 'city_all', origin: 'בית שמש' },
    { mode: 'internal', origin: 'בית שמש' },
    { mode: 'route', origin: 'בית שמש', destination: 'ירושלים' },
    { mode: 'route', origin: 'ירושלים', destination: 'בית שמש' },
    { mode: 'city_all', origin: 'בני ברק' },
  ];

  const ICONS = {
    flag: 'M5 21V4M5 4h12l-2.5 4 2.5 4H5',
    car: 'M5 11l2-5h10l2 5M4 11h16v6H4zM7 17v2M17 17v2M7.5 14h1M15.5 14h1',
    search: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M16.2 16.2L21 21',
    person: 'M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8M4 21a8 8 0 0 1 16 0',
    contact: 'M10 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8M3 21a7 7 0 0 1 11.5-5.4M15.5 19l2 2 4-4',
    back: 'M4 12h16M14 6l6 6-6 6',
    forward: 'M15 6l-6 6 6 6',
    down: 'M6 9l6 6 6-6',
    up: 'M6 15l6-6 6 6',
    timer: 'M12 5a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 9v4l3 2M9 2h6',
    send: 'M3 12L21 4l-4 16-5-6zM12 14l9-10',
    external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
    sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
    refresh: 'M20 11a8 8 0 1 0-2.3 6.7M20 4v7h-7',
    speak: 'M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12',
    quiet: 'M4 9h4l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6',
    phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
    chat: 'M4 20l1.3-4A8 8 0 1 1 8 18.8z',
    nav: 'M20 4L4 11l7 2 2 7z',
    copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
    pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11zM12 7.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5',
    close: 'M7 7l10 10M17 7L7 17',
    route: 'M6 20a2 2 0 1 0 0-4a2 2 0 1 0 0 4M18 8a2 2 0 1 0 0-4a2 2 0 1 0 0 4M8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7',
    more: 'M5 12h1M11.5 12h1M18 12h1',
    star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
    block: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M5.6 5.6l12.8 12.8',
    edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
    clip: 'M20 11.5l-8.2 8.2a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8',
    mic: 'M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6',
    play: 'M8 5.5v13l10.5-6.5z',
    pause: 'M8 5v14M16 5v14',
  };

  const state = {
    tab: 'rides', view: 'new', me: null, rides: [], mine: [], loaded: false, offline: false,
    phone: '', challenge: null, resendAt: 0,
    searchDraft: '', builder: { mode: 'city_all', origin: '', destination: '', radius: 5 },
  };
  const root = document.getElementById('app');
  const busyRides = new Set();
  // מרחק וזמן אמיתיים שהנהג ביקש, לפי נסיעה
  const realRoutes = new Map();
  let reportedSearching = null;
  let toastTimer;
  let loadSeq = 0;

  const device = () => JSON.parse(native.state());

  // העדפות תצוגה וקיצורים נשמרים בטלפון
  function pref(key, fallback) {
    try {
      const saved = native.getPref(key);
      return saved ? JSON.parse(saved) : fallback;
    } catch (err) {
      return fallback;
    }
  }
  const setPref = (key, value) => native.setPref(key, JSON.stringify(value));

  // הגדרות שנשמרות בטלפון נשמרות גם בשרת לפי מספר הנהג, וחוזרות אחרי מחיקה והתקנה מחדש.
  // לא כולל הרשאות של הטלפון (מיקום, התראות, סוללה): את אלה אנדרואיד דורש לאשר שוב.
  const BACKUP_PAGE = ['saved', 'last', 'usage', 'size', 'compact', 'theme', 'showKm', 'showEta', 'askBusy', 'logRange',
    'colors', 'density', 'lines', 'hiddenChats', 'replies', 'tgKeys'];
  // שם בהגדרות הטלפון -> הפעולה שמחזירה אותו. alerts אחרון, כי הדלקת הקראה מדליקה גם התראות
  const BACKUP_DEVICE = {
    speechMode: 'setSpeechMode', alertSound: 'setAlertSound', speakPrice: 'setSpeakPrice', speakScreenOff: 'setSpeakScreenOff',
    speechRate: 'setSpeechRate', speechVolume: 'setSpeechVolume', respectQuiet: 'setRespectQuiet', maxKm: 'setMaxKm',
    alertMinutes: 'setAlertMinutes', popupSeconds: 'setPopupSeconds', chatAlerts: 'setChatAlerts', speech: 'setSpeech', alerts: 'setAlerts',
  };
  let backupSent = null; // מה ששמור בשרת עכשיו. null = עוד לא נבדק מאז הכניסה
  let backupBusy = false;

  function phoneSettings() {
    const info = device();
    const page = {};
    for (const key of BACKUP_PAGE) {
      const value = pref(key, null);
      if (value !== null) page[key] = value;
    }
    const phone = { speakParts: info.speakParts, mutedChats: info.mutedChats };
    for (const key of Object.keys(BACKUP_DEVICE)) phone[key] = info[key];
    return { page, phone };
  }

  function restoreSettings(saved) {
    for (const key of BACKUP_PAGE) if (saved.page?.[key] !== undefined) setPref(key, saved.page[key]);
    const phone = saved.phone || {};
    for (const [part, on] of Object.entries(phone.speakParts || {})) native.setSpeakPart(part, on === true);
    if (Array.isArray(phone.mutedChats)) native.setMutedChats(JSON.stringify(phone.mutedChats));
    for (const [key, setter] of Object.entries(BACKUP_DEVICE)) if (phone[key] !== undefined) native[setter](phone[key]);
    applySize();
  }

  async function syncSettings() {
    const phone = state.me?.phone;
    if (!phone || !state.me.features?.prefsBackup || backupBusy || !device().loggedIn) return;
    backupBusy = true;
    try {
      if (backupSent === null) {
        const { saved } = await api('GET', '/prefs');
        if (state.me?.phone !== phone) return;
        // טלפון חדש, התקנה מחדש או נהג אחר באותו טלפון: מחזירים. אחרת מה שבטלפון הוא הקובע
        const owner = pref('prefsOwner', '');
        if (saved && (pref('prefsFresh', false) || (owner && owner !== phone))) {
          restoreSettings(saved);
          toast('ההגדרות שלך חזרו');
          if (!typing()) render();
        }
        setPref('prefsOwner', phone);
        setPref('prefsFresh', false);
        backupSent = JSON.stringify(saved);
      }
      const now = phoneSettings();
      const text = JSON.stringify(now);
      if (text === backupSent) return;
      await api('POST', '/prefs', now);
      if (state.me?.phone === phone) backupSent = text;
    } catch (err) {
      // בלי חיבור: ננסה שוב בטעינה הבאה
    } finally {
      backupBusy = false;
    }
  }

  // כפתורי התשובה המהירה לבוט בטלגרם: הנהג עורך בהגדרות. מה שמוצג = מה שנשלח
  const TG_KEYS_DEFAULT = ['0', '3', '5', '7', '10', '15'];
  const TG_KEYS_MAX = 8;
  function tgKeys() {
    const saved = pref('tgKeys', null);
    if (!Array.isArray(saved)) return TG_KEYS_DEFAULT.slice();
    return saved.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim()).slice(0, TG_KEYS_MAX);
  }

  // טקסט מהקבוצות נכנס רק כ-text node, אף פעם לא כ-HTML
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    Object.assign(el, props || {});
    for (const child of children.flat(Infinity)) {
      if (child === null || child === undefined || child === false) continue;
      el.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return el;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const shape = document.createElementNS(ns, 'path');
    const attributes = {
      class: 'icon', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
    };
    for (const [key, value] of Object.entries(attributes)) svg.setAttribute(key, value);
    shape.setAttribute('d', ICONS[name]);
    svg.append(shape);
    return svg;
  }

  function button(content, action, className = '', label = '') {
    const el = h('button', { type: 'button', className }, content);
    if (label) el.setAttribute('aria-label', label);
    el.onclick = async () => {
      if (el.disabled) return;
      el.disabled = true;
      try {
        await action();
      } catch (err) {
        toast(err.message);
      } finally {
        el.disabled = false;
      }
    };
    return el;
  }

  function toggle(on, action, label) {
    const el = button('', action, on ? 'switch on' : 'switch', label);
    el.setAttribute('role', 'switch');
    el.setAttribute('aria-checked', String(on));
    return el;
  }

  function segments(options, selected, choose) {
    return h('div', { className: 'segments' }, options.map(([value, label]) => {
      const el = button(label, () => choose(value), value === selected ? 'selected' : '');
      el.setAttribute('aria-pressed', String(value === selected));
      return el;
    }));
  }

  function toast(message) {
    const el = document.getElementById('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
  }

  const closeSheet = () => document.querySelector('.overlay')?.remove();

  function sheet(...content) {
    closeSheet();
    document.getElementById('toast').classList.remove('show');
    const overlay = h('div', { className: 'overlay' }, h('div', { className: 'sheet' }, content));
    overlay.onclick = (event) => {
      if (event.target === overlay) overlay.remove();
    };
    document.body.append(overlay);
    return overlay;
  }

  window.onNativeReply = (id, json) => {
    pending.get(id)?.(JSON.parse(json));
    pending.delete(id);
  };

  async function api(method, path, body) {
    const result = await new Promise((resolve) => {
      const id = ++nextId;
      pending.set(id, resolve);
      native.request(id, method, `/api/app${path}`, JSON.stringify(body || {}));
    });
    if (result.status === 200) return result.body;
    if (result.status === 401) {
      resetSession();
      renderLogin();
    }
    const error = new Error(result.status === 0 ? 'אין חיבור לשרת' : result.body?.error || 'הפעולה נכשלה');
    error.status = result.status;
    throw error;
  }

  function resetSession() {
    loadSeq++;
    closeSheet();
    busyRides.clear();
    realRoutes.clear();
    reportedSearching = null;
    backupSent = null;
    chats.reset();
    log.reset();
    settings.reset();
    Object.assign(state, {
      tab: 'rides', view: 'new', me: null, rides: [], mine: [], loaded: false, challenge: null, setup: false,
      searchDraft: '', builder: { mode: 'city_all', origin: '', destination: '', radius: 5 },
    });
  }

  async function secure(operation, args) {
    const result = await new Promise((resolve) => {
      const id = ++nextId;
      pending.set(id, resolve);
      native.secure(id, operation, JSON.stringify(args || {}));
    });
    if (result.status === 200) return result.body;
    if (result.status === 401) {
      resetSession();
      renderLogin();
    }
    const error = new Error(result.status === 0 ? 'אין חיבור לשרת' : result.body?.error || 'הפעולה נכשלה');
    error.status = result.status;
    throw error;
  }

  // בחירת תמונה, סרטון או קובץ ושליחה לצ'אט. null = הנהג ביטל
  const progressOf = new Map();
  window.onNativeProgress = (id, done) => progressOf.get(id)?.(done);
  // source: 'photo' / 'video' (המצלמה), 'file' (גלריה וקבצים), או 'voice' (ההקלטה שרצה עכשיו)
  async function sendFile(chat, caption, onProgress, source = 'file') {
    if (!native.sendFile) throw new Error('צריך לעדכן את האפליקציה כדי לשלוח קבצים');
    const id = ++nextId;
    if (onProgress) progressOf.set(id, onProgress);
    const result = await new Promise((resolve) => {
      pending.set(id, resolve);
      if (source === 'voice') native.sendRecording(id, chat);
      else native.sendFile(id, chat, caption || '', source);
    });
    progressOf.delete(id);
    if (result.status === 200) return result.body;
    if (result.status === 499) return null;
    const error = new Error(result.status === 0 ? 'אין חיבור לשרת' : result.body?.error || 'הקובץ לא נשלח');
    error.status = result.status;
    throw error;
  }

  // התחברות
  function renderLogin(message = '') {
    const error = h('p', { className: 'error' }, message);
    const guarded = (action) => async () => {
      error.textContent = '';
      try {
        await action();
      } catch (err) {
        error.textContent = err.message;
      }
    };

    async function requestCode() {
      const result = await api('POST', '/auth/request', { phone: state.phone });
      state.challenge = result.challengeId;
      state.codeInSelfChat = result.selfChat === true;
      state.resendAt = Date.now() + result.resendIn * 1000;
      renderLogin();
    }

    let content;
    if (!state.challenge) {
      const phone = h('input', {
        id: 'phone', className: 'number', type: 'tel', inputMode: 'tel', autocomplete: 'tel',
        placeholder: '05X-XXXXXXX', value: state.phone,
      });
      phone.setAttribute('aria-label', 'מספר טלפון');
      phone.oninput = () => { state.phone = phone.value; };
      content = [
        h('p', null, 'הקלד את מספר הטלפון שלך. קוד כניסה יישלח בוואטסאפ מהבוט.'),
        phone,
        button('שלח לי קוד', guarded(requestCode), 'primary'),
      ];
    } else {
      const code = h('input', {
        id: 'code', className: 'number', type: 'tel', inputMode: 'numeric', autocomplete: 'one-time-code',
        placeholder: '000000',
      });
      code.setAttribute('aria-label', 'קוד כניסה');
      content = [
        h('p', null, `אם המספר ${state.phone} רשום במערכת, נשלח אליו קוד בוואטסאפ. לא רשום? פנה למנהל.`),
        state.codeInSelfChat ? h('p', null, 'הבוט לא זמין כרגע, ולכן הקוד מחכה בוואטסאפ בצ\'אט שלך עם עצמך (בלי התראה). אם הוואטסאפ שלך לא מקושר, צריך לחכות שהבוט יחזור.') : null,
        code,
        button('כניסה', guarded(async () => {
          const digits = code.value.replace(/\D/g, '');
          await api('POST', '/auth/verify', { challengeId: state.challenge, code: digits, device: navigator.userAgent.slice(0, 60) });
          resetSession();
          await start();
        }), 'primary'),
        button('שלח קוד חדש', guarded(async () => {
          const left = Math.ceil((state.resendAt - Date.now()) / 1000);
          if (left > 0) throw new Error(`אפשר לבקש שוב בעוד ${left} שניות`);
          await requestCode();
        })),
        button('החלף מספר', () => { state.challenge = null; renderLogin(); }, 'link'),
      ];
    }
    if (native.openPrivacy) content.push(button('מדיניות פרטיות', () => native.openPrivacy(), 'link'));
    root.replaceChildren(h('div', { className: 'login' },
      h('div', { className: 'mark' }, icon('car')), h('h1', null, 'תפסתי בוט'), content, error));
  }

  // מסך פתיחה: כל האישורים שהאפליקציה תצטרך, במקום אחד. הכול אפשר לדלג, ואפשר לחזור לזה מההגדרות
  function setupItems() {
    const info = device();
    const has = (fn) => typeof native[fn] === 'function';
    return [
      {
        key: 'notifications', glyph: '🔔', title: 'התראות על נסיעות',
        why: 'בלי זה לא תדע שהגיעה נסיעה כשהאפליקציה סגורה.',
        done: info.notifications, action: () => native.fixNotifications(),
      },
      {
        key: 'battery', glyph: '🔋', title: 'לעבוד גם כשהמסך כבוי',
        why: info.store ? 'כדי שהטלפון לא ירדים את ההתראות: לוחצים אשר, בוחרים "סוללה", ואז "ללא הגבלה".'
          : 'מבטל את הגבלת הסוללה, כדי שהטלפון לא ירדים את ההתראות.',
        done: info.battery, action: () => native.fixBattery(),
      },
      {
        key: 'location', glyph: '📍', title: 'מיקום, למרחק עד הנסיעה',
        why: 'מציג כמה רחוקה כל נסיעה, גם כשהאפליקציה סגורה ויש חיפוש פעיל. המיקום נשלח לשרת רק כשמחפשים סביבך (ובחיפוש שזז איתך, כל עוד הוא פעיל), ולשירות מפות רק כשלוחצים "מרחק אמיתי".',
        done: info.location && info.locationAllowed, action: () => native.setLocation(true),
      },
      has('micAllowed') ? {
        key: 'mic', glyph: '🎤', title: 'מיקרופון, להודעות קוליות',
        why: 'מקליט רק כשאתה מחזיק את כפתור ההקלטה בצ\'אט.',
        done: native.micAllowed(), action: () => native.askMic(),
      } : null,
      has('contactsAllowed') ? {
        key: 'contacts', glyph: '👤', title: 'אנשי קשר, לשמות בצ\'אטים',
        why: 'מציג שמות כמו שהם שמורים אצלך. השמות לא יוצאים מהטלפון.',
        done: native.contactsAllowed(), action: () => native.askContacts(),
      } : null,
      {
        key: 'chats', glyph: '💬', title: 'הצ\'אטים מהוואטסאפ באפליקציה',
        why: 'לקרוא ולענות לסדרנים מתוך האפליקציה. צריך לשלוח הודעת אישור אחת מהוואטסאפ שלך.',
        done: chats.isPaired(), action: () => finishSetup(true), label: 'חבר',
      },
    ].filter(Boolean);
  }

  function finishSetup(pairChats = false) {
    setPref('setupDone', true);
    state.setup = false;
    if (pairChats) {
      state.tab = 'chats';
      render();
      return chats.startPairing();
    }
    render();
    load();
  }

  function renderSetup() {
    const items = setupItems();
    const left = items.filter((item) => !item.done).length;
    root.replaceChildren(h('div', { className: 'setup' },
      // דילוג קטן למעלה, בלי לגלול עד הסוף
      left ? button('דלג', () => finishSetup(), 'link setup-skip') : null,
      h('div', { className: 'mark' }, icon('car')),
      h('h1', null, left ? 'כמה אישורים, ומתחילים' : 'הכול מוכן!'),
      h('p', { className: 'muted' }, left
        ? 'כדי שהכול יעבוד חלק אחר כך. כל אחד אפשר לדלג, ואפשר לחזור לזה מההגדרות.'
        : 'אפשר להתחיל לקבל נסיעות.'),
      h('div', { className: 'setup-list' }, items.map((item) => h('div', { className: `setup-item${item.done ? ' done' : ''}` },
        h('span', { className: 'setup-glyph' }, item.glyph),
        h('div', null, h('strong', null, item.title), h('p', { className: 'muted' }, item.why)),
        item.done ? h('span', { className: 'ok setup-ok' }, '✓')
          : button(item.label || 'אשר', item.action, item.key === 'chats' ? 'green' : 'primary')))),
      button(left ? 'המשך לאפליקציה' : 'סיום', () => finishSetup(), 'primary wide'),
      left ? h('p', { className: 'muted setup-later' }, 'מה שלא אישרת ישאל שוב רק כשתצטרך אותו.') : null));
  }

  // חיפושים
  const searchKey = (s) => `${s.mode}|${s.origin}|${s.destination || ''}`;

  function searchLabel(s) {
    if (s.live) return `📍 זז איתי · ${s.radiusKm || 5} ק"מ${s.place ? ` · עכשיו ב${s.place}` : ''}`;
    if (s.mode === 'near') return `📍 ${s.place || 'סביבי'} · ${s.radiusKm || 5} ק"מ`;
    if (s.mode === 'route' && s.destination) return `${s.origin} ← ${s.destination}`;
    if (s.mode === 'internal') return `${s.origin}, פנימי`;
    if (s.mode === 'to') return `🎯 ל${s.destination}, מכל מקום`;
    return s.origin || s.displayText || 'חיפוש';
  }

  function searchCommand(s) {
    const name = (city) => COMMAND_NAME[city] || city;
    // origin של חיפוש מיקום הוא כבר פקודה: "סביב חשמונאים 5 ק"מ"
    if (s.mode === 'near') return `פנוי ${s.origin}`;
    if (s.mode === 'route') return `פנוי ${name(s.origin)} ${name(s.destination)}`;
    if (s.mode === 'internal') return `פנוי ${name(s.origin)} פנימי`;
    // "יעד ים": כל נסיעה שמגיעה לעיר, לא משנה מאיפה
    if (s.mode === 'to') return `יעד ${name(s.destination)}`;
    return `פנוי ${name(s.origin)}`;
  }

  function typedCommand(text) {
    // השרת מוסיף "פנוי" לפני "פ", ואז "פ שמש ים" הופך בטעות לפנימי
    const command = text.trim().replace(/^פ(?=\s|$)/, 'פנוי').replace(/\s+/g, ' ');
    if (!command || command === 'פנוי') throw new Error('כתוב גם עיר, לדוגמה: פנוי ירושלים');
    if (/^(פנוי )?(הכל|הכול)$/.test(command)) throw new Error('אי אפשר לחפש הכול. בחר עיר.');
    return command;
  }

  function currentSearches() {
    const search = state.me?.search;
    if (!search?.active) return [];
    return search.searches?.length ? search.searches : [search];
  }

  function savedSearches() {
    const list = pref('saved', DEFAULT_SAVED);
    return Array.isArray(list) ? list.filter((s) => s && s.origin && s.mode) : DEFAULT_SAVED;
  }

  // החיפוש הקבוע: כמה פעמים הופעל כל חיפוש (גם מהוואטסאפ), כדי שהמתג "פנוי" יחזיר אותו בלחיצה.
  // נשמר בטלפון: { counts: { פקודה: { n, at } }, active: [פקודות פעילות], pinned: פקודה שהנהג קבע }
  const USAGE_DAYS = 30;
  function usage() {
    const u = pref('usage', null);
    return { counts: u?.counts && typeof u.counts === 'object' ? u.counts : {}, active: Array.isArray(u?.active) ? u.active : [], pinned: typeof u?.pinned === 'string' ? u.pinned : '' };
  }

  // נקרא בכל פעם שמגיע מצב החיפוש מהשרת. חיפוש נספר פעם אחת כשהוא מתחיל
  function noteSearches() {
    if (!state.me) return;
    const u = usage();
    const now = currentSearches().map(searchCommand);
    const started = now.filter((c) => !u.active.includes(c));
    if (!started.length && now.length === u.active.length) return;
    for (const c of started) u.counts[c] = { n: (u.counts[c]?.n || 0) + 1, at: Date.now() };
    // חיפושים ישנים יוצאים מהספירה
    for (const [c, v] of Object.entries(u.counts)) if (Date.now() - (v.at || 0) > USAGE_DAYS * 86400000) delete u.counts[c];
    u.active = now;
    setPref('usage', u);
    if (now.length) setPref('last', now[0]);
  }

  // מה המתג "פנוי" מפעיל: מה שהנהג קבע, אחרת החיפוש הנפוץ ביותר, אחרת האחרון
  function usualSearch() {
    const u = usage();
    if (u.pinned) return { command: u.pinned, why: 'pinned' };
    const top = Object.entries(u.counts).sort((a, b) => b[1].n - a[1].n || b[1].at - a[1].at)[0];
    if (top && top[1].n >= 2) return { command: top[0], why: 'usual' };
    const last = pref('last', '');
    return last ? { command: last, why: 'last' } : null;
  }

  function setPinned(command) {
    const u = usage();
    u.pinned = command || '';
    setPref('usage', u);
  }

  // שם יפה לפקודה: לפי קיצור או חיפוש פעיל עם אותה פקודה, אחרת הפקודה בלי "פנוי"
  function commandLabel(command) {
    const known = [...savedSearches(), ...currentSearches()].find((s) => searchCommand(s) === command);
    return known ? searchLabel(known) : command.replace(/^פנוי /, '').replace(/ פנימי$/, ', פנימי');
  }

  // "סביבי בזמן אמת 5": החיפוש זז עם הנהג, והטלפון שולח מיקום כל עוד הוא פעיל
  const LIVE_COMMAND = /זמן אמת/;
  const liveSearch = () => currentSearches().find((s) => s.live) || null;

  async function applySearch(command, add = false) {
    if (LIVE_COMMAND.test(command)) {
      if (!pref('liveOk', false)) return askLive(() => applySearch(command, add));
      command = `סביבי בזמן אמת ${await locate()} ${/(\d+)\s*(?:ק|$)/.exec(command)?.[1] || 5}`;
    }
    const result = await api('POST', add ? '/search/add' : '/search', { command });
    state.searchDraft = '';
    state.me.search = result.search;
    noteSearches();
    const list = currentSearches();
    closeSheet();
    toast(add ? 'החיפוש נוסף' : `מחפש: ${list.map(searchLabel).join(', ')}`);
    state.tab = 'rides';
    render();
    await load();
  }

  // כשכבר מחפשים, שואלים אם להוסיף או להחליף
  async function chooseSearch(command, label) {
    if (!state.me) throw new Error('אין חיבור לשרת. נסה שוב.');
    if (!state.me.search?.active) return applySearch(command);
    const canAdd = state.me.features?.multiSearch;
    sheet(
      h('h2', null, label),
      h('p', { className: 'muted' }, `עכשיו מחפש: ${currentSearches().map(searchLabel).join(', ')}`),
      canAdd ? button('הוסף לחיפושים', () => applySearch(command, true), 'primary wide') : null,
      button('החלף את החיפוש', () => applySearch(command), canAdd ? 'wide' : 'primary wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  // תפוס בלחיצה אחת. החיפוש נשמר, ולחיצה על המתג מחזירה אותו
  async function goBusy() {
    const list = currentSearches();
    if (list.length) setPref('last', searchCommand(list[0]));
    const result = await api('POST', '/search/stop');
    state.me.search = result.search;
    noteSearches();
    closeSheet();
    native.stopSpeaking();
    toast('אתה תפוס. לחיצה על המתג מחזירה את החיפוש.');
    render();
  }

  function confirmStop() {
    if (!pref('askBusy', false)) return goBusy();
    sheet(
      h('h2', null, 'לעבור לתפוס?'),
      h('p', { className: 'muted' }, 'כל החיפושים ייעצרו ולא יגיעו נסיעות חדשות.'),
      button('כן, אני תפוס', goBusy, 'dark wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  async function removeSearch(search) {
    if (currentSearches().length < 2 || !state.me.features?.multiSearch) return confirmStop();
    const result = await api('POST', '/search/remove', { id: search.id });
    state.me.search = result.search;
    noteSearches();
    render();
  }

  // המיקום מהטלפון, נשלח לשרת רק עכשיו (הפעלת חיפוש סביב הנהג), מעוגל ל-1 מטר בערך
  function currentPoint() {
    try {
      const raw = typeof native.here === 'function' ? native.here() : '';
      const [lat, lng] = String(raw || '').split(',').map(Number);
      return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    } catch (err) {
      return null;
    }
  }

  // לפני הפעם הראשונה: מה נשלח ומתי, כי המיקום נשלח גם כשהאפליקציה סגורה
  function askLive(start) {
    sheet(
      h('h2', null, 'חיפוש שזז איתך'),
      h('p', null, 'כל עוד החיפוש הזה פעיל, האפליקציה שולחת את המיקום שלך לשרת, גם כשהיא סגורה או שהמסך כבוי. כך הנסיעות מגיעות מהמקום שבו אתה נמצא.'),
      h('p', null, 'השרת שומר רק את המיקום האחרון, בלי היסטוריה. כשהחיפוש נעצר, השליחה נעצרת.'),
      h('p', { className: 'muted' }, 'זה צורך יותר סוללה, אז כדאי לחבר למטען ברכב.'),
      button('מסכים, תתחיל', () => {
        setPref('liveOk', true);
        closeSheet();
        return start();
      }, 'primary wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  async function searchAroundMe(radius) {
    const command = `סביב ${await locate()} ${radius}`;
    return chooseSearch(command, `📍 ${radius} ק"מ סביבך`);
  }

  // המיקום מהטלפון: "lat,lng"
  async function locate() {
    if (typeof native.here !== 'function') throw new Error('צריך לעדכן את האפליקציה. בינתיים כתוב: סביב חשמונאים 5');
    const info = device();
    if (!info.location || !info.locationAllowed) {
      native.setLocation(true);
      throw new Error('צריך לאשר מיקום, ואז ללחוץ שוב');
    }
    let point = currentPoint();
    // מיקום ראשון אחרי הדלקה: מחכים עד 10 שניות
    for (let i = 0; !point && i < 20; i++) {
      if (i === 0) toast('מאתר את המיקום שלך...');
      await new Promise((r) => setTimeout(r, 500));
      point = currentPoint();
    }
    if (!point) throw new Error('לא הצלחתי לאתר מיקום. בדוק שהמיקום בטלפון דלוק ונסה שוב.');
    return `${point.lat.toFixed(5)},${point.lng.toFixed(5)}`;
  }

  function cityPicker(title, choose) {
    const filter = h('input', { id: 'city', placeholder: 'חפש עיר', autocomplete: 'off' });
    filter.setAttribute('aria-label', 'חפש עיר');
    const list = h('div', { className: 'cities' });
    const clean = (value) => value.replace(/["'״׳\s]/g, '').replace(/יי/g, 'י');
    const draw = () => {
      const found = CITIES.filter((city) => clean(city).includes(clean(filter.value)));
      list.replaceChildren(...(found.length
        ? found.map((city) => button(city, () => {
          closeSheet();
          choose(city);
          render();
        }, 'chip'))
        : [h('p', { className: 'muted' }, 'העיר לא ברשימה. אפשר לכתוב אותה ב"חיפוש בהקלדה".')]));
    };
    filter.oninput = draw;
    draw();
    sheet(h('h2', null, title), filter, list);
  }

  // שם הסדרן כמו באנשי הקשר בטלפון (נשאר בטלפון), ואם אין: השם מהקבוצה
  const contactName = new Map();
  window.addEventListener('focus', () => contactName.clear());
  function savedName(ride) {
    const phone = String(ride.contact || '');
    if (!phone || !native.contactNames || !native.contactsAllowed || !native.contactsAllowed()) return '';
    if (!contactName.has(phone)) {
      try {
        contactName.set(phone, JSON.parse(native.contactNames(JSON.stringify([phone])))[phone] || '');
      } catch {
        contactName.set(phone, '');
      }
    }
    return contactName.get(phone);
  }
  const dispatcherName = (ride) => savedName(ride) || ride.dispatcher || '';
  // סימן קטן ליד שם ששמור אצל הנהג באנשי הקשר
  function savedMark() {
    const mark = h('span', { className: 'saved-mark', title: 'שמור אצלך באנשי הקשר' }, icon('contact'));
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', 'שמור באנשי הקשר');
    return mark;
  }

  // הקראה
  function toggleSpeech() {
    // הושתק מההתראה ("🔇 השתק"): הלחיצה מחזירה את הקול
    if (device().soundMuted && native.setSoundMuted) {
      native.setSoundMuted(false);
      toast('הקול של הנסיעות חזר');
      render();
      return;
    }
    const on = !device().speech;
    native.setSpeech(on);
    const tok = device().alertSound === 'tok';
    if (on) {
      toast(tok ? '"טוק" קצר על כל נסיעה, כשהמסך דלוק' : 'צפצוף והקראה, כשהמסך דלוק');
      if (!tok && device().voice === 'missing') voiceHelp();
    } else {
      toast(tok ? 'הצליל כבוי' : 'ההקראה כבויה');
    }
    render();
  }

  function voiceHelp() {
    sheet(
      h('h2', null, 'חסר קול בעברית בטלפון'),
      h('p', null, 'בהגדרות הדיבור של הטלפון בחר "שירותי הדיבור של Google" או מנוע של סמסונג עם עברית, והורד קול בעברית. אחר כך חזור לאפליקציה.'),
      button('פתח הגדרות דיבור', () => native.fixVoice(), 'primary wide'),
      button('סגור', closeSheet, 'link wide'));
  }

  function speak(text) {
    if (device().voice === 'missing') return voiceHelp();
    native.speak(text);
  }

  // נסיעות
  const clock = (ms) => {
    const date = new Date(ms);
    const time = date.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
    return date.toDateString() === new Date().toDateString()
      ? time
      : `${date.toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' })} ${time}`;
  };
  function age(ms) {
    const minutes = Math.floor((Date.now() - ms) / 60000);
    if (minutes < 1) return 'עכשיו';
    if (minutes === 1) return 'לפני דקה';
    return minutes < 25 ? `לפני ${minutes} דקות` : clock(ms);
  }
  const local = (phone) => phone.replace(/^972/, '0');

  // הערכה: קו ישר כפול 1.3, ומהירות ממוצעת לפי המרחק
  const etaMinutes = (km) => Math.max(1, Math.round((km / (km < 8 ? 28 : km < 30 ? 50 : 72)) * 60));
  const kmText = (km) => (km < 1 ? 'פחות מק"מ' : `${km < 10 ? km.toFixed(1) : Math.round(km)} ק"מ`);

  // approx = הכתובת לא זוהתה, והנקודה היא מרכז העיר. אז זמן נסיעה רק מטעה ("3 דקות" לרחוב בצד השני של העיר)
  // precision: house (הבית עצמו), street (הרחוב), place (מקום עם שם), zone (מרכז השכונה), city (מרכז העיר)
  const exactPickup = (ride) => ['house', 'street', 'place'].includes(ride.pickup?.precision);
  function distanceLabel(ride) {
    if (!ride.pickup) return '';
    const km = native.distance(ride.pickup.lat, ride.pickup.lng);
    if (km < 0) return '';
    const parts = [];
    if (ride.pickup.precision === 'zone') {
      if (pref('showKm', true)) parts.push(`כ-${kmText(km)} ממך`);
      if (pref('showEta', true)) parts.push(`כ-${etaMinutes(km)} דק'`);
      parts.push(ride.pickupHood ? `מרכז ${ride.pickupHood}` : 'מרכז השכונה');
      return parts.join(' · ');
    }
    if (ride.pickup.approx) {
      if (km < 6) return pref('showKm', true) ? 'באזור העיר שלך · הכתובת לא זוהתה' : '';
      if (pref('showKm', true)) parts.push(`כ-${kmText(km)} עד מרכז העיר`);
      if (pref('showEta', true)) parts.push(`כ-${etaMinutes(km)} דק'`);
      return parts.join(' · ');
    }
    if (pref('showKm', true)) parts.push(`${km < 1 ? kmText(km) : `כ-${kmText(km)}`} ממך`);
    if (pref('showEta', true)) parts.push(`כ-${etaMinutes(km)} דק' נסיעה`);
    return parts.join(' · ');
  }

  // המיקום דלוק ומאושר, אבל עוד אין מיקום מהטלפון
  function locationWaiting() {
    const info = device();
    return Boolean(info.location && info.locationAllowed);
  }

  // נסיעות שהמסלול שלהן מחושב עכשיו (הכפתור מראה "מחפש...")
  const routing = new Set();

  // הכתובת בכמה ניסוחים: רחוב ועיר, רחוב בלי מספר, בלי "רחוב"/"רח'", והטקסט של Waze
  function addressQueries(ride) {
    const town = ride.pickupTown || '';
    const out = [];
    const add = (text) => {
      const q = String(text || '').replace(/['׳"״]/g, ' ').replace(/\s+/g, ' ').trim();
      if (q.length >= 2 && !out.includes(q)) out.push(q);
    };
    const label = String(ride.pickupLabel || '').replace(/^(?:ב|מ)?(?:רחוב|רח['׳]?)\s+/, '').trim();
    if (label) {
      add(`${label} ${town}`);
      const noNumber = label.replace(/\s*\d+[א-ת]?\s*$/, '').trim();
      if (noNumber && noNumber !== label) add(`${noNumber} ${town}`);
      if (!town) add(label);
    }
    try {
      add(ride.waze ? new URL(ride.waze).searchParams.get('q') : '');
    } catch (err) {
      // אין טקסט ב-Waze
    }
    return out.slice(0, 4);
  }

  async function realRoute(ride, quiet = false) {
    const info = device();
    if (!info.location || !info.locationAllowed) {
      if (quiet) return;
      native.setLocation(true);
      throw new Error('צריך לאשר מיקום, ואז ללחוץ שוב');
    }
    // כמה ניסוחים של הכתובת, שורה לכל אחד. הטלפון מנסה אותם לפי הסדר בשני שירותי מפות
    const query = exactPickup(ride) ? '' : addressQueries(ride).join('\n');
    if (routing.has(ride.id)) return;
    routing.add(ride.id);
    if (!quiet) render();
    let result;
    try {
      result = await new Promise((resolve) => {
        const id = ++nextId;
        pending.set(id, resolve);
        native.route(id, ride.pickup.lat, ride.pickup.lng, query);
      });
    } finally {
      routing.delete(ride.id);
    }
    if (!quiet) render();
    if (result.status !== 200) {
      if (quiet) return;
      throw new Error(result.status === 0 ? 'אין חיבור' : result.body?.error || 'לא הצלחתי לחשב מסלול');
    }
    // נקודה מדויקת מהשרת (בית או רחוב): המסלול מדויק גם בלי חיפוש כתובת בטלפון
    realRoutes.set(ride.id, { ...result.body, exact: Boolean(result.body.exact || exactPickup(ride)) });
    render();
  }

  // מסלול אמיתי אוטומטי לנסיעות החדשות שהכתובת שלהן ידועה: נסיעה אחת כל 4 שניות, רק כשהאפליקציה פתוחה
  const autoQueue = [];
  const autoTried = new Set();
  let autoBusy = false;
  function autoRoute(ride) {
    if (!pref('autoRoute', true) || state.hidden || autoTried.has(ride.id) || realRoutes.has(ride.id)) return;
    if (!ride.pickup || ride.pickup.approx || Date.now() - ride.at > 5 * 60 * 1000) return;
    const info = device();
    if (!info.location || !info.locationAllowed) return;
    const km = native.distance(ride.pickup.lat, ride.pickup.lng);
    if (km < 0 || km > 40) return;
    autoTried.add(ride.id);
    autoQueue.push(ride);
    if (!autoBusy) nextAuto();
  }
  async function nextAuto() {
    const ride = autoQueue.shift();
    if (!ride) {
      autoBusy = false;
      return;
    }
    autoBusy = true;
    try {
      await realRoute(ride, true);
    } catch (err) {
      // שקט: ההערכה נשארת
    }
    setTimeout(nextAuto, 4000);
  }

  function tooFar(ride) {
    const max = device().maxKm;
    return max > 0 && ride.pickup ? native.distance(ride.pickup.lat, ride.pickup.lng) > max : false;
  }

  // הקבוצה של הנסיעה, כמו צ'אט: ההודעות האחרונות שהבוט ראה
  async function groupSheet(ride) {
    if (!ride.groupJid) throw new Error('ההודעות של הקבוצה הזו לא זמינות');
    if (!chats.isPaired()) {
      sheet(h('h2', null, ride.group || 'קבוצה'),
        h('p', null, 'כדי לראות את הקבוצה, חבר קודם את הצ\'אטים בלשונית וואטסאפ. כך ההודעות עוברות מוצפנות.'),
        button('לחיבור הצ\'אטים', () => { closeSheet(); state.tab = 'chats'; render(); }, 'primary wide'),
        button('סגור', closeSheet, 'link wide'));
      return;
    }
    const body = await secure('group', { jid: ride.groupJid });
    const list = body.messages.length
      ? body.messages.map((m) => h('div', { className: m.me ? 'bubble out' : 'bubble in' },
        m.me ? null : h('div', { className: 'bubble-name' }, m.name || 'חבר בקבוצה'),
        h('div', { className: 'bubble-text' }, links.nodes(m.text)),
        h('div', { className: 'bubble-meta' }, clock(m.at))))
      : [h('p', { className: 'bubble-system' }, 'עוד אין הודעות. הן נאספות מהרגע שהבוט עלה, ונשמרות רק בזיכרון.')];
    const thread = h('div', { className: 'thread group-thread' }, list);
    sheet(h('h2', null, body.name || ride.group || 'קבוצה'),
      h('p', { className: 'muted' }, `${body.messages.length} הודעות אחרונות`),
      thread,
      button('סגור', closeSheet, 'link wide'));
    thread.scrollTop = thread.scrollHeight;
  }

  // לחיצה על נסיעה פותחת אותה בחלון צף, עם כל הפרטים והכפתורים
  function openRide(ride) {
    native.stopSpeaking();
    sheet(rideCard(ride, { full: true }), button('סגור', closeSheet, 'link wide'));
  }

  const WHEN_ICON = { at: '⏰', now: '⚡', eta: '⚡', soon: '⏳', in: '⏳', time: '🕐', calm: '🐢', later: '📅' };
  // משלוח (שקית, קרטון, חבילה): תגית בולטת ליד הזמן
  const isDelivery = (ride) => Array.isArray(ride.speech?.extras) && ride.speech.extras.includes('משלוח');

  // הכותרת: "פנימי שמש" קטן, ומתחת בגדול מאיפה לאן. בין ערים: הערים בגדול והכתובות מתחת
  function headlineOf(ride) {
    const [left = '', right = ''] = String(ride.title).split(' ← ');
    const [a0, a1 = ''] = left.split(' · ');
    const [b0 = '', b1 = ''] = right.split(' · ');
    const hood = ride.pickupHood && !left.includes(ride.pickupHood) ? ride.pickupHood : '';
    if (/^פנימי /.test(a0)) {
      const main = a1 && b0 ? `${a1} ← ${b0}` : a1 || b0;
      return h('div', { className: 'route' },
        h('span', { className: 'route-tag' }, a0),
        main ? h('div', { className: 'route-main' }, main) : null,
        hood ? h('div', { className: 'route-sub' }, `📍 ${ride.pickupLabel}, ${hood}`) : null);
    }
    const cities = b0 ? `${a0} ← ${b0}` : a0;
    const pick = a1 ? `📍 ${a1}${hood ? `, ${hood}` : ''}` : '';
    const drop = b1 ? `🏁 ${b1}` : '';
    return h('div', { className: 'route' },
      h('div', { className: 'route-main' }, cities),
      pick || drop ? h('div', { className: 'route-sub' }, [pick, drop].filter(Boolean).join('   ')) : null);
  }

  // נסיעה שהגיעה גם מטלגרם וגם מוואטסאפ: ride.also הוא המקור השני. כאן היא נראית כמו נסיעה רגילה מהמקור הזה,
  // ו-claimSource אומר לשרת דרך איפה לבקש
  const sourceOf = (ride, source) => ({ ...ride, ...(ride.source === source ? {} : ride.also), id: ride.id, claimSource: source });
  const claimOf = (ride) => {
    if (!ride.claimLink && !ride.claimPage) return claim(ride);
    return ride.claimVia === 'server' ? claimViaServer(ride) : claimByLink(ride);
  };

  // שני כפתורי "ת", אחד לכל מקור, בצבע שלו. "לפרטי" ושעון רק כשיש מקור שאפשר לכתוב בו חופשי
  function bothActions(ride, more) {
    const text = state.me?.filters?.claimText;
    const word = text && text !== 'תן' ? text : 'ת';
    const sides = [sourceOf(ride, 'whatsapp'), sourceOf(ride, 'telegram')];
    const big = sides.map((side) => {
      const wa = side.claimSource === 'whatsapp';
      return button([h('b', null, word), h('small', null, wa ? 'בוואטסאפ' : 'בטלגרם')], () => claimOf(side), `claim-side ${wa ? 'wa' : 'tg'}`,
        `${word} ${wa ? 'בוואטסאפ' : 'בטלגרם'}`);
    });
    const plain = sides.find((side) => !side.claimLink && !side.claimPage);
    const direct = plain && !plain.groupOnly && !plain.requestOnly;
    return [h('div', { className: 'actions both' }, big, plain ? null : more),
      plain ? h('div', { className: 'actions' },
        direct ? button('לפרטי', () => claim(plain, { privateOnly: true })) : null,
        button(direct ? icon('timer') : [icon('timer'), ' זמן הגעה'], () => claimSheet(plain), direct ? 'timer' : '', 'זמן הגעה או טקסט חופשי'), more) : null];
  }

  function rideCard(ride, opts = {}) {
    const actions = [];
    const both = Boolean(ride.also) && ride.status === 'new' && ride.canClaim;
    if (both) {
      // הכפתורים בשורות משלהם (bothActions)
    } else if (ride.status === 'new' && ride.canClaim && (ride.claimLink || ride.claimPage)) {
      // תופסים רק דרך הקישור או הכפתור של התחנה: כפתור אחד, בלי "לפרטי" ובלי זמן הגעה.
      // השרת לוחץ בעצמו כשהוא יכול (כפתור בטלגרם, דרייבוט בוואטסאפ). אחרת הקישור נפתח בטלפון
      actions.push(button('ת', () => (ride.claimVia === 'server' ? claimViaServer(ride) : claimByLink(ride)), 'primary main', 'תפיסה דרך הקישור'));
    } else if (ride.status === 'new' && ride.canClaim && ride.groupOnly) {
      // "לבקש בקבוצה ולא באישי": רק תגובה בקבוצה, בלי "לפרטי"
      const text = state.me?.filters?.claimText;
      actions.push(
        button(text && text !== 'תן' ? text : 'ת', () => claim(ride), 'primary main', 'תגובה בקבוצה בלבד'),
        button(icon('timer'), () => claimSheet(ride), 'timer', 'זמן הגעה או טקסט חופשי'));
    } else if (ride.status === 'new' && ride.canClaim && ride.requestOnly) {
      // "לבקש במספר הזה בלבד": "ת" אחד שנשלח רק למספר שבנסיעה, לא בקבוצה
      const text = state.me?.filters?.claimText;
      actions.push(button(text && text !== 'תן' ? text : 'ת', () => claim(ride), 'primary main', 'נשלח רק למספר שבנסיעה'));
    } else if (ride.status === 'new' && ride.canClaim) {
      const text = state.me?.filters?.claimText;
      actions.push(
        button(text && text !== 'תן' ? text : 'ת', () => claim(ride), 'primary main'),
        button('לפרטי', () => claim(ride, { privateOnly: true })),
        button(icon('timer'), () => claimSheet(ride), 'timer', 'זמן הגעה או טקסט חופשי'));
    }
    if (ride.status === 'requested') {
      actions.push(
        button('קיבלתי', () => gotRide(ride), 'primary main'),
        button('לא קיבלתי', () => missedDialog(ride)));
    }
    if (ride.status === 'got') {
      actions.push(
        button('סיימתי', () => finishDialog(ride), 'primary main'),
        button('התבטלה', () => missedDialog(ride, true)));
    }
    if (ride.status === 'done') actions.push(button([icon('edit'), ' עריכה'], () => log.editSheet(ride)));
    if (ride.status === 'missed') actions.push(button('בכל זאת קיבלתי', () => gotRide(ride)));
    // תותים לסדרן: אפשר לקבוע ולשנות בכל זמן אחרי שקיבלת
    if (ride.status === 'got' || ride.status === 'done') {
      actions.push(button(ride.fee ? '✂️ תותים' : '✂️ תותים?', () => log.feeSheet(ride), ride.fee ? 'fee-btn' : 'fee-btn unset'));
    }

    const tool = (name, label, action) => button([icon(name), label], action);
    // רק שדות שהשרת סימן כבדוקים. בשרת ישן המסלול, המחיר והניווט עלולים להיות שגויים
    const checked = ride.checked === true;
    const route = checked && ride.from && ride.to && ride.from !== ride.to ? `${ride.from} ← ${ride.to}` : '';
    const price = checked || ride.status === 'done' ? ride.price : null;
    const live = ride.status === 'new' || ride.status === 'requested';
    const distance = live ? distanceLabel(ride) : '';
    const real = live ? realRoutes.get(ride.id) : null;
    if (live && ride.status === 'new') autoRoute(ride);
    const head = checked && ride.title ? headlineOf(ride) : null;
    const customer = chats.customerFor(ride);
    const at = ride.status === 'new' ? age(ride.at) : clock(ride.doneAt || ride.requestedAt || ride.at);
    // במצב צפוף שורת הכלים נפתחת בכפתור, כדי שייכנסו יותר נסיעות
    const folded = !opts.full && pref('density', 'compact') === 'compact' && (both || actions.length > 0);
    const tools = rideTools(ride, tool, live, checked, folded, opts.full);
    const moreButton = folded ? button(icon('more'), () => tools.classList.toggle('show'), 'more', 'עוד פעולות') : null;

    const telegram = ride.source === 'telegram';
    const card = h('article', { className: `ride${opts.full ? ' full' : ''}${ride.also ? ' both' : telegram ? ' tg' : ''}` },
      ride.also
        ? h('div', { className: 'source-both' }, h('span', { className: 'source-tag wa' }, '🟢 וואטסאפ'), h('span', { className: 'source-tag' }, '✈️ טלגרם'))
        : telegram ? h('div', { className: 'source-tag' }, '✈️ טלגרם') : null,
      h('div', { className: 'top' },
        button([`${ride.favorite ? '⭐ ' : ''}${dispatcherName(ride) ? `${ride.group} · ${dispatcherName(ride)}` : ride.group}`, savedName(ride) ? savedMark() : null], () => groupSheet(ride), 'group group-link', `הקבוצה ${ride.group}`),
        h('span', { className: ride.status === 'new' && Date.now() - ride.at < 120000 ? 'age fresh' : 'age' }, at)),
      ride.also ? h('div', { className: 'top' }, button(`גם ב: ${ride.also.group || (ride.also.source === 'telegram' ? 'טלגרם' : 'וואטסאפ')}`, () => groupSheet(sourceOf(ride, ride.also.source)), 'group group-link')) : null,
      head || route || price
        ? h('div', { className: 'headline' },
          head || h('div', { className: 'route' }, route),
          price ? h('div', { className: 'price' }, `₪${price}`) : null)
        : null,
      checked && live && (ride.when || isDelivery(ride))
        ? h('div', { className: 'when-row' },
          isDelivery(ride) ? h('div', { className: 'when delivery' }, '📦 משלוח') : null,
          ride.when && !(isDelivery(ride) && ride.whenKind === 'now' && ride.whenImplied) ? h('div', { className: `when ${ride.whenKind || ''}` }, WHEN_ICON[ride.whenKind] || '🕐', ` ${ride.when}`) : null)
        : null,
      // מסלול אמיתי שחושב מחליף את ההערכה, ולא נוסף לידה
      real
        ? h('div', { className: 'distance' }, icon('pin'), `${kmText(real.km)} ממך · ${real.minutes} דק' נסיעה`,
          h('span', { className: 'real' }, real.exact ? 'מסלול אמיתי' : 'מסלול עד השכונה'))
        : distance ? h('div', { className: 'distance' }, icon('pin'), distance)
          : live && ride.pickup && locationWaiting() ? h('div', { className: 'distance waiting' }, icon('pin'), 'מחפש את המיקום שלך...') : null,
      // הכפתור הגדול: מרחק וזמן אמיתיים, ישר בכרטיס (לא בתפריט ⋯)
      live && ride.pickup && !(real && real.exact)
        ? button([icon('route'), routing.has(ride.id) ? 'מחפש את הכתובת...' : real ? 'חפש שוב את הכתובת המדויקת' : 'מרחק אמיתי עד האיסוף'],
          () => realRoute(ride), routing.has(ride.id) ? 'real-route busy' : 'real-route')
        : null,
      real && !real.exact && ride.pickup?.precision !== 'zone' ? h('p', { className: 'distance-note' }, 'עד מרכז השכונה. הכתובת המדויקת לא נמצאה') : null,
      ride.manual ? null : opts.full ? h('p', { className: 'ride-text' }, links.nodes(ride.text, plainText)) : rideText(ride.text),
      opts.full && ride.also?.text && sameText(ride.also.text) !== sameText(ride.text)
        ? h('div', { className: 'also-text' }, h('p', { className: 'muted' }, `הנוסח ב${ride.also.source === 'telegram' ? 'טלגרם' : 'וואטסאפ'}:`), h('p', { className: 'ride-text' }, links.nodes(ride.also.text, plainText)))
        : null,
      ride.note ? h('p', { className: 'note' }, ride.note) : null,
      ride.fee && (ride.status === 'got' || ride.status === 'done') ? h('p', { className: 'note fee-note' }, `✂️ ${log.feeText(ride)}`) : null,
      STATUS[ride.status] ? h('div', { className: `state ${ride.status}` }, ride.approvedAt && ride.status === 'got' ? '✅ הסדרן אישר לך' : STATUS[ride.status]) : null,
      customer ? button([icon('phone'), h('span', null, `חייג ללקוח ${customer}`)], () => native.dial(customer), 'call') : null,
      opts.full ? rideDetails(ride) : null,
      ride.status === 'new' && !ride.canClaim ? h('p', { className: 'muted' }, 'עבר הזמן לבקש את הנסיעה') : null,
      both ? bothActions(ride, moreButton) : actions.length ? h('div', { className: 'actions' }, actions, moreButton) : null,
      tools);
    if (!opts.full) {
      card.onclick = (event) => {
        if (event.target.closest('button, a, input, .ride-text')) return;
        openRide(ride);
      };
    }
    return card;
  }

  // פרטים מלאים בחלון של הנסיעה: מי הסדרן ומה המספר שלו, מתי ביקשת, אושרת וסיימת, וכמה נשאר לך
  const fullClock = (ms) => new Date(ms).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' });
  function rideDetails(ride) {
    if (ride.status === 'new') return null;
    const row = (label, ...value) => h('div', { className: 'detail-row' }, h('span', { className: 'muted' }, label), h('span', null, ...value));
    const rows = [];
    const name = dispatcherName(ride);
    if (!ride.manual) {
      rows.push(row('סדרן', name || 'לא ידוע', savedName(ride) ? savedMark() : null));
      rows.push(row('טלפון', ride.contact ? h('strong', { className: 'detail-phone' }, local(String(ride.contact))) : 'אין מספר בנסיעה'));
      rows.push(row('קבוצה', `${ride.group || '—'}${ride.source === 'telegram' ? ' (טלגרם)' : ''}`));
      if (ride.also) rows.push(row(`גם ב${ride.also.source === 'telegram' ? 'טלגרם' : 'וואטסאפ'}`, ride.also.group || '—'));
      rows.push(row('פורסמה', fullClock(ride.at)));
      if (ride.requestedAt) rows.push(row('ביקשתי', fullClock(ride.requestedAt)));
      if (ride.approvedAt) rows.push(row('הסדרן אישר', fullClock(ride.approvedAt)));
    }
    if (ride.doneAt) rows.push(row(ride.manual ? 'תאריך' : 'סיימתי', fullClock(ride.doneAt)));
    if (ride.from || ride.to) rows.push(row('מסלול', [ride.from, ride.to].filter(Boolean).join(' ← ')));
    if (ride.price) rows.push(row('מחיר', `₪${ride.price}`));
    if (ride.fee) rows.push(row('תותים', log.feeText(ride)));
    if (ride.price && ride.feeAmount) rows.push(row('נשאר לך', `₪${Math.round((ride.price - ride.feeAmount) * 100) / 100}`));
    const phone = ride.contact ? String(ride.contact) : '';
    return h('div', { className: 'ride-details' },
      h('h3', null, 'פרטי הנסיעה'),
      rows,
      phone ? h('div', { className: 'detail-actions' },
        button([icon('phone'), ' חייג לסדרן'], () => native.dial(local(phone)), 'call'),
        button([icon('chat'), ' וואטסאפ'], () => native.whatsapp(phone)),
        button([icon('copy'), ' העתק מספר'], () => {
          native.copy(local(phone));
          toast('המספר הועתק');
        })) : null);
  }

  function rideTools(ride, tool, live, checked, folded, full) {
    return h('div', { className: folded ? 'tools folded' : 'tools' },
        ride.canChat ? tool('chat', 'צ\'אט', () => {
          closeSheet();
          native.stopSpeaking();
          return chats.openRide(ride);
        }) : null,
        checked && ride.waze ? tool('nav', 'Waze', () => native.navigate(ride.waze)) : null,
        ride.status !== 'new' && !full ? tool('more', 'פרטים מלאים', () => openRide(ride)) : null,
        ride.status !== 'new' && ride.status !== 'done' ? tool('edit', 'עריכה', () => log.editSheet(ride)) : null,
        // "הנסיעות שלי": מחיקה ישר מהנסיעה, בלי להיכנס לעריכה
        ride.status !== 'new' ? tool('trash', 'מחק', () => log.removeSheet(ride)) : null,
        ride.manual ? null : tool('speak', 'הקרא', () => speak(shortSpeech(ride))),
        ride.manual ? null : tool('copy', 'העתק', () => {
          native.copy(ride.text);
          toast('הנסיעה הועתקה');
        }),
        // דיווח על הנסיעה: מגיע לקבוצת התיקונים יחד עם הנסיעה
        ride.manual || !state.me?.features?.report ? null : tool('flag', 'דיווח', () => reportRideSheet(ride)),
        // סדרן מועדף: הנסיעות שלו יגיעו מסומנות ⭐ (גם בוואטסאפ)
        ride.contact && !ride.manual ? tool('star', ride.favorite ? 'הסר ממועדפים' : 'סדרן מועדף', () => toggleFavorite(ride)) : null,
        // חסימת סדרן או תחנה: הנסיעות שלהם לא יגיעו יותר (גם לא בוואטסאפ)
        ride.manual ? null : tool('block', 'חסום סדרן', () => blockSheet(ride)));
  }

  // כמו בשרת: טקסט מנורמל ומרופד, ו"תחנה" / "התחנה" / "תחנת" הם אותה מילה
  function stationKey(value) {
    const norm = String(value || '').toLowerCase().replace(/[֑-ׇ]/g, '').replace(/["'`´׳״“”‘’]/g, '')
      .replace(/[^א-ת0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    return ` ${norm} `.split(' ').map((w) => (/^[והבלמש]?ה?תחנ[הת]$/.test(w) ? 'תחנת' : w)).join(' ');
  }

  // שם שנראה כמו תחנה (מספר, "תחנה", "מוניות"...), ולא שם פרטי כמו "דוד"
  function looksLikeStation(name) {
    const key = stationKey(name);
    return /\d/.test(key) || /(?:^| )[והבלמש]?ה?(?:תחנ[הת]|מוניות|מונית|הסעות|הסעים|טקסי|מוקד|סדרנות|קווים)(?= )/.test(key);
  }

  // "תחנת 8080" / "תחנה מוניות הדר" שכתוב בנסיעה, כהצעה לשם התחנה.
  // לא "מהתחנה המרכזית", "תחנת רכבת" או "מתחת", שהם מקום ולא תחנת מוניות
  const STATION_NOT = /^ה?(?:מרכזית|רכבת|אוטובוס|אוטובוסים|דלק|רכבל|קלה|הסעה)$/;
  const STATION_GENERIC = /^ה?(?:מוניות|מונית|הסעות|טקסי)$/;
  function stationIn(ride) {
    const words = stationKey(ride.text).trim().split(' ');
    for (let i = 0; i < words.length - 1; i++) {
      if (words[i] !== 'תחנת' || STATION_NOT.test(words[i + 1])) continue;
      const first = words[i + 1];
      const second = STATION_GENERIC.test(first) && words[i + 2] && !STATION_NOT.test(words[i + 2]) ? ` ${words[i + 2]}` : '';
      if (first.length >= 2) return `תחנת ${first}${second}`;
    }
    return '';
  }

  async function saveBlocks(patch) {
    const body = await api('POST', '/filters', patch);
    state.me.filters = body.filters;
    return body.filters;
  }

  function blockSheet(ride) {
    native.stopSpeaking();
    const f = state.me?.filters || {};
    const name = dispatcherName(ride);
    const suggested = stationIn(ride) || (looksLikeStation(name) ? name : '');
    const input = h('input', { id: 'block-station', value: suggested, maxLength: 40, placeholder: 'למשל: תחנת 8080' });
    input.setAttribute('aria-label', 'שם התחנה');
    const done = (text, keep) => {
      // הנסיעות שכבר ברשימה מהסדרן הזה יורדות מיד
      state.rides = state.rides.filter((r) => r === ride ? false : !keep(r));
      closeSheet();
      toast(text);
      render();
    };
    sheet(
      h('h2', null, '🚫 חסימת סדרן'),
      h('p', { className: 'muted' }, 'נסיעות מהסדרן או מהתחנה לא יגיעו יותר, לא באפליקציה ולא בוואטסאפ. מבטלים ב"הגדרות" > "נסיעות וסינון".'),
      ride.contact
        ? button(`חסום את ${name ? `${name} · ` : ''}${ride.contact.replace(/^972/, '0')}`, async () => {
          await saveBlocks({ blockedDispatchers: [...(f.blockedDispatchers || []), ride.contact] });
          done('🚫 הסדרן נחסם', (r) => r.contact === ride.contact);
        }, 'primary wide')
        : h('p', { className: 'notice' }, 'אין לסדרן הזה מספר. אפשר לחסום לפי שם התחנה.'),
      h('h3', null, 'או לחסום תחנה לפי שם'),
      h('p', { className: 'muted' }, 'כל נסיעה שכתוב בה השם הזה, או שנשלחת בשם הזה, לא תגיע.'),
      input,
      button('חסום תחנה', async () => {
        const station = input.value.trim();
        if (station.length < 2) throw new Error('הקלד את שם התחנה');
        await saveBlocks({ blockedStations: [...(f.blockedStations || []), station] });
        const key = stationKey(station);
        done(`🚫 התחנה "${station}" נחסמה`, (r) => stationKey(r.text).includes(key) || stationKey(r.dispatcher).includes(key));
      }, 'wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  // הקראה מהכפתור: כמו בהתראה, לפי המצב שנבחר (עם פרטים / בלי פרטים), והמחיר
  // כמו Speech.compose באפליקציה וכמו composeSpeech בשרת: לפי מה שהנהג בחר בהגדרות
  function composeSpeech(parts, detail, on) {
    if (!parts || !on) return '';
    const route = detail ? parts.route : parts.short;
    const list = [parts.title && (on.title || !route) ? parts.title : '', route];
    if (detail) {
      if (on.pickup !== false) list.push(parts.pickup);
      if (parts.when && on[parts.whenGroup]) list.push(parts.when);
      if (on.extras) list.push(...(parts.extras || []));
    }
    return list.filter((x) => x && String(x).trim()).join('. ');
  }

  function shortSpeech(ride) {
    const info = device();
    const detail = info.speechMode !== 'short';
    const said = composeSpeech(ride.speech, detail, info.speakParts) || (detail ? ride.spokenDetail || ride.spoken : ride.spoken);
    const route = said || (ride.checked && ride.from && ride.to && ride.from !== ride.to ? `מ${ride.from} ל${ride.to}` : '');
    // מחיר רק כשהנהג ביקש בהגדרות, בדיוק כמו בהקראה האוטומטית
    const price = info.speakPrice && ride.checked && ride.price ? `. ${ride.price} שקלים` : '';
    if (route) return route + price;
    return plainText(ride.text).split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 2).join('. ').slice(0, 120);
  }

  function reportRideSheet(ride) {
    native.stopSpeaking();
    const area = h('textarea', { id: 'ride-report', rows: 4, maxLength: 1000, placeholder: 'מה לא בסדר? לדוגמה: לא מתאימה לחיפוש שלי, המסלול זוהה לא נכון, המחיר לא נכון...' });
    area.setAttribute('aria-label', 'מה לא בסדר בנסיעה');
    sheet(
      h('h2', null, 'דיווח על הנסיעה'),
      h('p', { className: 'muted' }, 'הדיווח מגיע לקבוצת התיקונים יחד עם הנסיעה הזו והחיפוש שלך.'),
      area,
      button('שלח דיווח', async () => {
        const text = area.value.trim();
        if (text.length < 3) throw new Error('כתוב מה לא בסדר');
        await api('POST', '/report', { text, rideId: ride.id, device: { version: device().version } });
        closeSheet();
        toast('הדיווח נשלח. תודה!');
      }, 'primary wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  async function toggleFavorite(ride) {
    const on = !ride.favorite;
    await api('POST', '/favorites', { phone: ride.contact, on, name: ride.dispatcher || '' });
    for (const r of [...state.rides, ...state.mine]) if (r.contact === ride.contact) r.favorite = on;
    ride.favorite = on;
    toast(on ? '⭐ נוסף למועדפים. הנסיעות שלו יגיעו מסומנות' : 'הוסר מהמועדפים');
    closeSheet();
    render();
  }

  // סימני הדגשה של טלגרם ווואטסאפ (**מודגש**, __נטוי__, ~~מחוק~~) לא מוצגים ככוכביות
  // קישורים לחיצים. ההדגשה מוסרת רק מהטקסט, כדי שלא לשבור כתובת עם __
  const links = window.createLinks({ h, native, openPhone: (phone, text) => chats.openPhone(phone, text) });
  // להשוואת הנוסח של שני המקורות: בלי שורות הקישור ("טלגרם ☚ ...") שתמיד שונות
  const sameText = (text) => plainText(text).split('\n').filter((l) => !/☚|https?:|t\.me\/|wa\.me\//.test(l)).join(' ').replace(/\s+/g, ' ').trim();
  const plainText = (text) => String(text || '').replace(/(\*\*|__|~~)(.+?)\1/g, '$2').replace(/\*\*|__/g, '');

  // טקסט מקוצר לפי ההגדרות. לחיצה פותחת את כולו
  function rideText(text) {
    const el = h('p', { className: 'ride-text clamp' }, links.nodes(text, plainText));
    el.onclick = () => el.classList.toggle('open');
    return el;
  }

  async function claim(ride, options = {}) {
    if (busyRides.has(ride.id)) return;
    busyRides.add(ride.id);
    try {
      native.stopSpeaking();
      await api('POST', '/rides/claim', { id: ride.id, privateOnly: Boolean(options.privateOnly), ...options, source: ride.claimSource });
      closeSheet();
      native.dismiss(ride.id);
      toast('הבקשה נשלחה. היא ב"הנסיעות שלי".');
      await load();
    } finally {
      busyRides.delete(ride.id);
    }
  }

  // השרת לוחץ על הכפתור או הקישור בשמך. לא הצליח: פותחים את הקישור בטלפון
  async function claimViaServer(ride) {
    try {
      await claim(ride);
    } catch (err) {
      if (!native.openClaimLink) throw err;
      await claimByLink(ride);
    }
  }

  // נסיעה עם קישור: פותחים את הקישור (וואטסאפ או טלגרם של הבוט), ומסמנים שביקשת
  async function claimByLink(ride) {
    if (!native.openClaimLink) return claim(ride);
    if (busyRides.has(ride.id)) return;
    busyRides.add(ride.id);
    try {
      native.stopSpeaking();
      native.openClaimLink(ride.claimLink || ride.claimPage);
      await api('POST', '/rides/claim', { id: ride.id, viaLink: true, source: ride.claimSource });
      closeSheet();
      native.dismiss(ride.id);
      toast('נפתח הקישור לתפיסה. הנסיעה ב"הנסיעות שלי".');
      await load();
    } finally {
      busyRides.delete(ride.id);
    }
  }

  function claimSheet(ride) {
    const base = state.me?.filters?.claimText || 'תן';
    const input = h('input', { id: 'claim-text', placeholder: 'או טקסט חופשי', maxLength: 40, autocomplete: 'off' });
    input.setAttribute('aria-label', 'טקסט חופשי');
    sheet(
      h('h2', null, 'תוך כמה דקות תגיע?'),
      h('p', { className: 'muted' }, `לחיצה שולחת מיד: "${base}" והמספר`),
      h('div', { className: 'minutes' },
        [1, 2, 3, 4, 5, 7, 10, 12, 15, 20, 25, 30].map((minutes) => button(minutes, () => claim(ride, { minutes })))),
      input,
      button('שלח את הטקסט', () => {
        const text = input.value.trim();
        if (!text) throw new Error('הקלד מה לשלוח');
        return claim(ride, { text });
      }, 'primary wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  async function outcome(ride, status, price, extra = {}) {
    const body = await api('POST', '/rides/outcome', { id: ride.id, status, price, ...extra });
    closeSheet();
    await load();
    return body;
  }

  // קיבלתי: ומיד השאלה כמה תותים להוריד לסדרן (אפשר "אחר כך")
  async function gotRide(ride) {
    const body = await outcome(ride, 'got');
    if (body?.ride && !body.ride.fee) log.feeSheet(body.ride);
  }

  // לא קיבלתי: שאלה אחת בלבד, אם למחוק את הנסיעה מהרשימה
  function missedDialog(ride, cancelled = false) {
    sheet(
      h('h2', null, cancelled ? 'הנסיעה התבטלה' : 'לא קיבלת את הנסיעה'),
      h('p', { className: 'muted' }, 'למחוק אותה מהרשימה?'),
      button('מחק מהרשימה', async () => {
        await outcome(ride, 'missed', undefined, { remove: true });
        toast('הנסיעה נמחקה מהרשימה');
      }, 'primary wide'),
      button('השאר ברשימה', () => outcome(ride, 'missed'), 'wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  function finishDialog(ride) {
    const price = h('input', { id: 'price', className: 'number', type: 'number', inputMode: 'decimal', value: (ride.checked || ride.status === 'done' ? ride.price : null) ?? '' });
    price.setAttribute('aria-label', 'מחיר');
    // התותים נשאלו כבר ב"קיבלתי": כאן רק מוצג כמה יורד, עם "שנה" למי שרוצה
    const fee = log.feePicker(ride, () => price.value, { compact: true });
    price.addEventListener('input', fee.refresh);
    sheet(
      h('h2', null, 'כמה קיבלת על הנסיעה?'),
      price,
      fee.el,
      button('שמור', async () => {
        if (price.value === '') throw new Error('הקלד כמה קיבלת');
        const value = fee.value();
        await outcome(ride, 'done', price.value, { fee: value });
        if (fee.makeDefault() && value.pct) await api('POST', '/fee/default', { pct: value.pct });
      }, 'primary wide'),
      button('ביטול', closeSheet, 'link wide'));
  }

  // לחיצה על התראה פותחת את הנסיעה, בלי לשלוח כלום
  function openFromNotification() {
    // מבקש לנסיעה שהנהג הפיץ: ללשונית ההפצה
    if (native.takePublish && native.takePublish()) {
      state.tab = 'publish';
      render();
      publish.open();
      return;
    }
    // הסדרן אישר: ישר לצ'אט איתו
    const approved = native.takeRideChat();
    if (approved) {
      const ride = state.mine.find((r) => r.id === approved) || state.rides.find((r) => r.id === approved);
      if (!ride) return toast('הנסיעה כבר לא ברשימה');
      // כבר בדרך לצ'אט: בלי החלון "קיבלת" מעליו
      if (ride.approvedAt > (Number(pref('approvalSeen', 0)) || 0)) setPref('approvalSeen', ride.approvedAt);
      if (chats.isPaired() && ride.canChat) return chats.openRide(ride);
      if (ride.contact) return native.whatsapp(String(ride.contact));
      return openRide(ride);
    }
    const chat = native.takeChat();
    if (chat) return chats.openChat(chat);
    const id = native.takeRide();
    if (!id) return;
    const ride = state.rides.find((r) => r.id === id) || state.mine.find((r) => r.id === id);
    if (ride) openRide(ride);
    else toast('הנסיעה כבר לא ברשימה');
  }

  // מסכים
  function warnings() {
    const info = device();
    const list = [];
    const add = (text, label, action) =>
      list.push(h('div', { className: 'banner' }, h('p', null, text), label ? button(label, action, 'primary wide') : null));
    if (state.offline) add('אין חיבור לשרת. ייתכן שהמידע לא מעודכן.', 'נסה שוב', load);
    if (!info.alerts) add('ההתראות כבויות, ולכן אין גם הקראה.', 'הפעל התראות', () => { native.setAlerts(true); render(); });
    else if (!info.notifications) add('ההתראות חסומות בטלפון.', 'אפשר התראות', () => native.fixNotifications());
    const lost = liveLost();
    if (lost) add(`המיקום שלך לא התעדכן ${lost} דקות${lost >= 15 ? ', ולכן לא מגיעות נסיעות מהחיפוש שזז איתך' : ''}. בדוק שהמיקום בטלפון דלוק ושיש קליטה.`, 'אתר שוב', () => { native.setLocation(true); return load(); });
    if (liveSearch() && info.locationPrecise === false) add('אישרת רק מיקום משוער, ולכן החיפוש שזז איתך יכול לטעות בכמה ק"מ.', 'אשר מיקום מדויק', () => native.setLocation(true));
    if (info.speech && info.muted) add('עוצמת המדיה על אפס, ולכן לא תשמע הקראה.');
    if (info.alerts && !info.battery) add('כדי שההתראות יגיעו כשהמסך כבוי, צריך לבטל את הגבלת הסוללה.', 'תקן עכשיו', () => native.fixBattery());
    if (state.me && !state.me.whatsappLinked && state.me.whatsappState !== 'reconnecting') {
      if (settings.canLink()) add('הוואטסאפ שלך לא מקושר, ולכן לא מגיעות נסיעות מהקבוצות ואי אפשר לשלוח "ת".', 'חבר עכשיו', () => shared.openSettings('whatsapp'));
      else add('הוואטסאפ שלך לא מקושר לבוט, ולכן אי אפשר לשלוח "ת". שלח לבוט הודעה כדי לקשר.');
    }
    // הבוט הראשי מנותק: האפליקציה עובדת, רק מול הבוט עצמו בוואטסאפ אין תשובות
    if (state.me?.botOnline === false) list.push(h('div', { className: 'banner info' }, h('p', null, 'הבוט בוואטסאפ לא זמין כרגע. כאן הכול ממשיך לעבוד: חיפושים, נסיעות ו"ת".')));
    return list;
  }

  // דקות מאז המיקום האחרון, אם עברו יותר מ-7. לפי שעון השרת, כי השעון בטלפון יכול לסטות
  function liveLost() {
    const live = liveSearch();
    if (!live || !state.me.serverTime) return 0;
    const minutes = Math.floor((state.me.serverTime - live.locatedAt) / 60000);
    return minutes >= 7 ? minutes : 0;
  }

  function empty(title, text) {
    return h('div', { className: 'empty' },
      h('div', { className: 'mark' }, icon('car')),
      state.loaded ? [h('strong', null, title), text] : 'טוען...');
  }

  const claimable = () => state.rides.filter((r) => r.status === 'new' && r.canClaim);
  const freshRides = () => claimable().filter((r) => !tooFar(r));

  function statusPanel() {
    const info = device();
    const list = currentSearches();
    const free = list.length > 0;
    const compact = pref('compact', true);
    const openSearch = () => {
      state.tab = 'search';
      render();
    };
    const fold = () => {
      setPref('compact', !compact);
      render();
    };
    const mainSwitch = toggle(free, async () => {
      if (free) return confirmStop();
      // החיפוש הקבוע מתחיל מיד, בלי לבחור ובלי להקליד
      const usual = usualSearch();
      if (usual) return applySearch(usual.command);
      openSearch();
    }, 'פנוי');
    const usual = usualSearch();
    const summary = free ? list.map(searchLabel).join(', ')
      : usual ? `במצב שינה · המתג מפעיל: ${commandLabel(usual.command)}${usual.why === 'pinned' ? ' ⭐' : ''}` : 'במצב שינה · בחר חיפוש';
    const label = h('button', { type: 'button', className: 'status-label', onclick: fold },
      h('strong', null, free ? 'פנוי' : 'תפוס'), h('span', null, summary));

    return h('section', { className: `status${free ? ' on' : ''}${compact ? ' compact' : ''}` },
      h('div', { className: 'status-head' },
        mainSwitch,
        label,
        button(icon(info.speech && !info.soundMuted ? 'speak' : 'quiet'), toggleSpeech,
          info.speech && !info.soundMuted ? 'round on' : 'round', info.soundMuted ? 'הקול מושתק. לחץ להחזרה' : 'הקראה'),
        button(icon(compact ? 'down' : 'up'), fold, 'round', compact ? 'הרחב' : 'הקטן')),
      compact ? null : h('div', { className: 'chips' },
        list.map((s) => button([icon('close'), searchLabel(s)], () => removeSearch(s), 'chip', `הסר ${searchLabel(s)}`)),
        (free ? [] : savedSearches().slice(0, 4)).map((s) => button(searchLabel(s), () => applySearch(searchCommand(s)), 'chip')),
        button('+ חיפוש', openSearch, 'chip add'),
        button([icon('pin'), info.location && info.locationAllowed ? 'מרחק פועל' : 'הפעל מרחק'], () => {
          if (info.location && info.locationAllowed) {
            state.tab = 'settings';
            settings.go('location');
          } else {
            native.setLocation(true);
          }
        }, info.location && info.locationAllowed ? 'chip selected' : 'chip')));
  }

  function newView() {
    const free = currentSearches().length > 0;
    const rides = freshRides();
    const hidden = claimable().length - rides.length;
    const billing = state.me?.billing;
    return [
      billing?.blocked ? h('div', { className: 'notice' },
        h('strong', null, '🔄 המנוי הסתיים'), h('p', null, device().store ? 'לכן לא מגיעות נסיעות חדשות.'
          : `כדי לקבל שוב נסיעות: ${billing.price} ₪ לחודש, ביט או פייבוקס ל-${billing.payPhone}.`),
        button(device().store ? 'למצב המנוי' : 'לחידוש המנוי', () => { state.tab = 'settings'; settings.go('subscription'); }, 'primary wide')) : null,
      warnings(),
      state.me ? statusPanel() : null,
      hidden ? h('p', { className: 'notice' }, `${hidden} נסיעות הוסתרו לפי מרחק`) : null,
      rides.length
        ? rides.map(rideCard)
        : empty(free ? 'ממתין לנסיעה מתאימה' : 'אין חיפוש פעיל',
          free ? 'היא תופיע כאן, ותקבל התראה.' : 'בחר עיר או מסלול ונתחיל.'),
    ];
  }

  const mineView = () => log.screen();

  const screens = {
    rides() {
      const tabs = segments([['new', 'נסיעות חדשות'], ['mine', 'הנסיעות שלי']], state.view, (view) => {
        state.view = view;
        render();
        if (view === 'mine') log.load();
      });
      tabs.classList.add('views');
      return [tabs, state.view === 'mine' ? mineView() : newView()];
    },

    search() {
      const b = state.builder;
      const saved = savedSearches();
      const nearOk = Boolean(state.me?.features?.nearSearch);
      const liveOk = Boolean(state.me?.features?.liveSearch && native.setLive);
      if (b.mode === 'near' && !nearOk) b.mode = 'city_all';
      const toMode = b.mode === 'to';
      const ready = toMode ? Boolean(b.destination) : b.origin && (b.mode !== 'route' || (b.destination && b.destination !== b.origin));
      const draft = toMode ? { mode: 'to', origin: '', destination: b.destination }
        : { mode: b.mode, origin: b.origin, destination: b.mode === 'route' ? b.destination : '' };
      const isSaved = saved.some((s) => searchKey(s) === searchKey(draft));

      const field = (label, key) => button(
        [icon('pin'), h('div', null, h('span', null, label), h('strong', null, b[key] || 'בחר עיר'))],
        () => cityPicker(label, (city) => { b[key] = city; }), 'field');

      const go = button('התחל לחפש', () => chooseSearch(searchCommand(draft), searchLabel(draft)), 'primary wide');
      go.disabled = !ready;

      // לפי מיקום: רדיוס, ואז סביבי (מהטלפון) או סביב עיר שבוחרים
      const radius = NEAR_RADII.includes(b.radius) ? b.radius : 5;
      const nearPart = () => [
        h('p', { className: 'muted' }, 'רדיוס'),
        segments(NEAR_RADII.map((r) => [r, `${r} ק"מ`]), radius, (r) => { b.radius = r; render(); }),
        h('p', { className: 'preview' }, `כל נסיעה שיוצאת עד ${radius} ק"מ ממך, לא משנה לאן.`),
        liveOk ? button([icon('pin'), 'עקוב אחרי המיקום שלי'], () => chooseSearch(`סביבי בזמן אמת ${radius} ק"מ`, `📍 ${radius} ק"מ סביבך, זז איתך`), 'primary wide') : null,
        liveOk ? h('p', { className: 'muted' }, 'החיפוש עובר איתך מעיר לעיר, בלי להפעיל אותו מחדש.') : null,
        button([icon('pin'), liveOk ? 'רק סביב המקום שאני בו עכשיו' : 'חפש סביבי'], () => searchAroundMe(radius), liveOk ? 'wide' : 'primary wide'),
        button(`או סביב עיר${b.origin ? `: ${b.origin}` : ''}`, () => cityPicker('סביב איזו עיר?', (city) => {
          b.origin = city;
          const command = `סביב ${COMMAND_NAME[city] || city} ${radius}`;
          chooseSearch(command, `📍 ${radius} ק"מ סביב ${city}`).catch((err) => toast(err.message));
        }), 'wide'),
        h('p', { className: 'muted' }, 'יישוב שלא ברשימה? בחיפוש בהקלדה כתוב למשל: סביב חשמונאים 5'),
      ];

      let preview = 'בחר עיר, והבוט יחפש בשבילך.';
      if (b.mode === 'route' && b.origin && b.origin === b.destination) preview = 'בחר שתי ערים שונות.';
      else if (ready && b.mode === 'route') preview = `רק נסיעות מ${b.origin} אל ${b.destination}.`;
      else if (ready && toMode) preview = `כל נסיעה שמגיעה ל${b.destination}, לא משנה מאיפה היא יוצאת.`;
      else if (toMode) preview = 'בחר לאן, והבוט ישלח כל נסיעה לשם.';
      else if (ready && b.mode === 'internal') preview = `רק נסיעות בתוך ${b.origin}.`;
      else if (ready) preview = `נסיעות בתוך ${b.origin} וגם ממנה החוצה.`;

      const input = h('input', { id: 'search', placeholder: 'לדוגמה: פ שמש ים', value: state.searchDraft, autocomplete: 'off' });
      input.setAttribute('aria-label', 'חיפוש בהקלדה');
      input.oninput = () => { state.searchDraft = input.value; };
      const typed = h('details', { open: Boolean(state.searchDraft) },
        h('summary', null, 'חיפוש בהקלדה'),
        input,
        button('חפש', () => {
          const command = typedCommand(input.value);
          return chooseSearch(command, command);
        }, 'wide'));

      return [
        h('section', { className: 'section' },
          h('h2', null, 'הקיצורים שלי'),
          saved.length
            ? h('div', { className: 'chips' },
              saved.map((s) => button(searchLabel(s), () => chooseSearch(searchCommand(s), searchLabel(s)), 'chip')))
            : h('p', { className: 'muted' }, 'שמור חיפוש והוא יופיע כאן.'),
          saved.length ? button('עריכת קיצורים', editShortcuts, 'link') : null),
        switchSection(),
        h('section', { className: 'section' },
          h('h2', null, 'חיפוש חדש'),
          segments(nearOk ? MODES : MODES.filter(([m]) => m !== 'near'), b.mode, (mode) => { b.mode = mode; render(); }),
          b.mode === 'near' ? nearPart() : [
          toMode ? null : field(b.mode === 'route' ? 'מאיפה' : 'עיר', 'origin'),
          b.mode === 'route' || toMode ? field('לאן', 'destination') : null,
          h('p', { className: 'preview' }, preview),
          go],
          b.mode !== 'near' && ready && !isSaved ? button('שמור כקיצור', () => {
            setPref('saved', [draft, ...saved].slice(0, 20));
            toast('הקיצור נשמר');
            render();
          }, 'wide') : null),
        h('section', { className: 'section' }, typed),
        h('p', { className: 'muted' }, 'כל לילה ב-02:00 החיפושים נעצרים.'),
      ];
    },

    publish: () => publish.screen(),
    chats: () => chats.screen(),
    settings: () => settings.screen(),
  };

  // מה המתג "פנוי" מפעיל, ואפשרות לקבוע חיפוש קבוע
  function switchSection() {
    const usual = usualSearch();
    const note = !usual ? 'עוד אין חיפוש קבוע. אחרי חיפוש ראשון, המתג יפעיל אותו.'
      : usual.why === 'pinned' ? 'קבעת את זה בעצמך.'
        : usual.why === 'usual' ? 'החיפוש שהפעלת הכי הרבה בחודש האחרון.' : 'החיפוש האחרון שלך.';
    return h('section', { className: 'section' },
      h('h2', null, 'המתג "פנוי" מפעיל'),
      h('p', null, h('strong', null, usual ? commandLabel(usual.command) : 'בחירת חיפוש')),
      h('p', { className: 'muted' }, note),
      button('לקבוע חיפוש אחר', pinSheet, 'wide'));
  }

  function pinSheet() {
    const u = usage();
    const options = [...new Set([
      ...Object.entries(u.counts).sort((a, b) => b[1].n - a[1].n).map(([c]) => c),
      ...savedSearches().map(searchCommand),
    ])].slice(0, 12);
    const pick = (command) => {
      setPinned(command);
      closeSheet();
      toast(command ? `המתג יפעיל: ${commandLabel(command)}` : 'המתג יפעיל את החיפוש הנפוץ');
      render();
    };
    sheet(
      h('h2', null, 'מה המתג "פנוי" יפעיל?'),
      button('אוטומטי: מה שאני מחפש הכי הרבה', () => pick(''), u.pinned ? 'wide' : 'primary wide'),
      options.map((c) => button(`${c === u.pinned ? '⭐ ' : ''}${commandLabel(c)}${u.counts[c]?.n ? ` (${u.counts[c].n === 1 ? 'פעם אחת' : `${u.counts[c].n} פעמים`})` : ''}`,
        () => pick(c), c === u.pinned ? 'primary wide' : 'wide')),
      button('ביטול', closeSheet, 'link wide'));
  }

  function editShortcuts() {
    const list = savedSearches();
    sheet(
      h('h2', null, 'עריכת קיצורים'),
      list.map((s) => h('div', { className: 'item' },
        h('div', null, searchLabel(s)),
        button('מחק', () => {
          setPref('saved', list.filter((other) => searchKey(other) !== searchKey(s)));
          render();
          editShortcuts();
        }, 'danger'))),
      button('סיום', closeSheet, 'dark wide'));
  }

  // צבעים שהנהג בחר: כפתור ראשי (ת), כפתורים משניים, כלים ונסיעות טלגרם
  const COLOR_KEYS = { primary: '--btn-main', secondary: '--btn-second', tools: '--btn-tools', telegram: '--tg' };
  function textOn(hex) {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#18222f' : '#ffffff';
  }
  function applyColors() {
    const colors = pref('colors', {});
    const style = document.documentElement.style;
    for (const [key, variable] of Object.entries(COLOR_KEYS)) {
      const value = /^#[0-9a-f]{6}$/i.test(colors[key] || '') ? colors[key] : '';
      if (value) {
        style.setProperty(variable, value);
        style.setProperty(`${variable}-text`, textOn(value));
      } else {
        style.removeProperty(variable);
        style.removeProperty(`${variable}-text`);
      }
    }
  }

  // גודל טקסט וערכת צבעים. "אוטומטי" לפי מצב הלילה של הטלפון
  function applySize() {
    applyColors();
    const size = pref('size', 'normal');
    const theme = pref('theme', 'light');
    const dark = theme === 'dark' || (theme === 'auto' && device().night);
    const density = pref('density', 'compact');
    const lines = pref('lines', 3);
    document.documentElement.className = [
      size === 'normal' ? '' : `size-${size}`, dark ? 'dark' : '', `density-${density}`, `lines-${lines}`,
    ].filter(Boolean).join(' ');
    native.setDark(dark);
  }

  function navButtons() {
    const fresh = freshRides().length;
    const unread = chats.unread();
    return TABS.map(([id, label, glyph]) => {
      // בהגדרות: תשובות חדשות מהמנהל, ועדכון אפליקציה זמין
      const settingsCount = (state.me?.support?.unread || 0) + (state.me?.appUpdate ? 1 : 0);
      const count = id === 'rides' ? fresh : id === 'chats' ? unread : id === 'settings' ? settingsCount : 0;
      return button([h('span', { className: 'pill' }, icon(glyph)), label, count ? h('span', { className: 'count' }, count) : null],
        () => {
          if (state.tab === id && id === 'settings') settings.back();
          if (state.tab === id && id === 'chats') chats.back();
          if (state.tab === id && id === 'publish') publish.back();
          state.tab = id;
          render();
          load();
          if (id === 'publish') publish.load();
        }, id === state.tab ? 'active' : '');
    });
  }

  // בצ'אט פתוח אין כותרת ותפריט, כמו בוואטסאפ
  function layout() {
    const shell = root.querySelector('.shell');
    if (!shell) return;
    shell.classList.toggle('chat-tab', state.tab === 'chats');
    shell.classList.toggle('in-chat', state.tab === 'chats' && chats.isOpen());
  }

  // בלי חיפוש פעיל ההתראות ברקע נכנסות לשינה. נדלקות מחדש כשמחפשים
  function reportSearching() {
    if (!state.me) return;
    // גם הפצה פעילה מחזיקה את ההתראות ברקע, כדי שמבקשים יגיעו
    const active = currentSearches().length > 0 || publish.active();
    if (active !== reportedSearching) {
      reportedSearching = active;
      native.setSearching(active);
    }
    // רק בחיפוש שזז עם הנהג הטלפון שולח מיקום
    native.setLive?.(Boolean(liveSearch()));
  }

  function render() {
    reportSearching();
    if (!device().loggedIn) {
      chats.setActive(false);
      return renderLogin();
    }
    if (state.setup) {
      chats.setActive(false);
      return renderSetup();
    }
    const key = state.tab === 'rides' ? `rides:${state.view}` : state.tab === 'settings' ? `settings:${settings.page()}`
      : state.tab === 'publish' ? `publish:${publish.page()}` : state.tab;
    const old = root.querySelector('main');
    const same = old?.dataset.key === key;

    if (same && state.tab === 'chats') {
      // לא מחליפים את המסך, כדי שהמקלדת וההודעה לא ייעלמו
      root.querySelector('nav').replaceChildren(...navButtons());
      chats.update();
      layout();
      chats.setActive(!state.hidden);
      return;
    }

    const scrollTop = same ? old.scrollTop : 0;
    // רענון לא סוגר הסברים שהנהג פתח
    const opened = same ? [...old.querySelectorAll('details')].map((el) => el.open) : [];

    const main = h('main', null, screens[state.tab]());
    main.dataset.key = key;
    main.querySelectorAll('details').forEach((el, i) => { el.open = el.open || Boolean(opened[i]); });

    const inPage = (state.tab === 'settings' && settings.page()) || (state.tab === 'publish' && publish.page());
    const title = state.tab === 'settings' ? settings.title() : state.tab === 'publish' ? publish.title()
      : TABS.find(([id]) => id === state.tab)[1];
    root.replaceChildren(h('div', { className: 'shell' },
      h('header', null,
        h('div', { className: 'title' },
          inPage ? button(icon('back'), () => (state.tab === 'publish' ? publish.back() : settings.back()), '', 'חזרה') : null,
          h('h1', null, title)),
        button(icon('refresh'), () => (state.tab === 'publish' ? Promise.all([load(), publish.load()]) : load()), '', 'רענן')),
      main,
      h('nav', null, navButtons())));
    main.scrollTop = scrollTop;
    layout();
    chats.setActive(state.tab === 'chats' && !state.hidden);
  }

  async function load() {
    if (!device().loggedIn) return;
    const seq = ++loadSeq;
    try {
      const [me, rides, mine] = await Promise.all([api('GET', '/me'), api('GET', '/rides'), api('GET', '/rides?view=mine')]);
      if (seq !== loadSeq) return;
      Object.assign(state, { me: settings.merge(me, state.me), rides: rides.rides, mine: mine.rides, loaded: true, offline: false });
      noteSearches();
      chats.refresh();
      if (state.tab === 'rides' && state.view === 'mine') log.load();
      if (state.me?.features?.publish && state.tab !== 'publish') publish.load();
    } catch (err) {
      if (seq !== loadSeq || err.status === 401) return;
      state.offline = true;
      state.loaded = true;
    }
    if (!state.offline) syncSettings();
    // לא מוחקים לנהג את מה שהוא מקליד
    if (!typing()) render();
    if (state.setup) return;
    if (!state.offline) openFromNotification();
    if (!state.offline) announceApproval();
    if (!state.offline) offerUpdate();
  }

  // הסדרן אישר ("ק" או מספר של לקוח) כשהאפליקציה פתוחה: חלון גדול עם כניסה לצ'אט
  const APPROVAL_FRESH_MS = 15 * 60 * 1000;
  function announceApproval() {
    const seen = Number(pref('approvalSeen', 0)) || 0;
    const fresh = state.mine.filter((r) => r.status === 'got' && r.approvedAt > seen && Date.now() - r.approvedAt < APPROVAL_FRESH_MS);
    if (!fresh.length) return;
    const ride = fresh.reduce((a, b) => (b.approvedAt > a.approvedAt ? b : a));
    setPref('approvalSeen', ride.approvedAt);
    if (state.hidden) return;
    const route = ride.spoken || (ride.from ? `${ride.from} ← ${ride.to}` : '');
    const goChat = () => {
      closeSheet();
      if (chats.isPaired() && ride.canChat) return chats.openRide(ride);
      if (ride.contact) return native.whatsapp(String(ride.contact));
      return openRide(ride);
    };
    sheet(
      h('div', { className: 'approved-sheet' },
        h('div', { className: 'approved-mark' }, '🎉'),
        h('h2', null, 'קיבלת! כנס לצ\'אט'),
        route ? h('p', { className: 'approved-route' }, route) : null,
        h('p', { className: 'muted' }, ride.approvedBy === 'phone'
          ? `${dispatcherName(ride) || 'הסדרן'} שלח לך מספר של לקוח`
          : `${dispatcherName(ride) || 'הסדרן'} אישר לך את הנסיעה`)),
      button([icon('chat'), h('span', null, ' לצ\'אט עם הסדרן')], goChat, 'primary wide approved-go'),
      button('אחר כך', closeSheet, 'link wide'));
  }

  // גרסה חדשה של האפליקציה: מציעים פעם אחת לכל גרסה (לא חובה). אחר כך זה נשאר כשורה בהגדרות
  let updateOffered = false;
  function offerUpdate() {
    const update = device().store ? null : state.me?.appUpdate; // גרסת החנות מתעדכנת רק מגוגל פליי
    if (!update || updateOffered || typing() || document.querySelector('.overlay')) return;
    if (pref('updateSkipped', '') === update.version) return;
    updateOffered = true;
    updateSheet(update);
  }
  function updateSheet(update) {
    sheet(
      h('h2', null, `📲 גרסה חדשה: ${update.version}`),
      h('p', { className: 'muted' }, `אצלך גרסה ${device().version}. מומלץ לעדכן, לא חובה.`),
      update.notes?.length ? h('ul', { className: 'update-notes' }, update.notes.map((n) => h('li', null, n))) : null,
      button('עדכן עכשיו', () => {
        closeSheet();
        if (native.openUpdate) native.openUpdate();
        toast('ההורדה נפתחת. אחרי שהיא מסתיימת, לוחצים על הקובץ ומתקינים.');
      }, 'primary wide'),
      button('אחר כך', () => {
        setPref('updateSkipped', update.version);
        closeSheet();
        toast('אפשר לעדכן בכל רגע מההגדרות');
      }, 'link wide'));
  }

  async function start() {
    applySize();
    if (!device().loggedIn) return renderLogin();
    // פעם אחת אחרי ההתקנה (או אחרי העדכון שהוסיף את המסך), ורק אם משהו עוד לא מאושר
    if (!pref('setupDone', false)) {
      setPref('prefsFresh', true); // עד שההגדרות השמורות בשרת נבדקו
      if (setupItems().some((item) => !item.done)) state.setup = true;
      else setPref('setupDone', true);
    }
    render();
    await load();
  }

  window.onNativeRide = load;
  window.onNativeTheme = () => {
    applySize();
  };
  // הקול בעברית נבדק ברקע, ומעדכן את המסך כשהתשובה מגיעה
  window.onNativeVoice = () => {
    if (device().loggedIn && !typing() && (root.querySelector('.shell') || state.setup)) render();
  };
  window.onNativePause = () => {
    state.hidden = true;
    syncSettings(); // שינוי אחרון לפני היציאה
    chats.setActive(false);
  };
  window.onNativeResume = () => {
    state.hidden = false;
    applySize();
    // אולי שמר איש קשר חדש, או אישר הרשאה בהגדרות של הטלפון: השמות נקראים מחדש
    contactName.clear();
    if (window.onNativeContacts) window.onNativeContacts();
    if (device().loggedIn) {
      chats.setActive(state.tab === 'chats' && Boolean(root.querySelector('.shell')));
      load();
      if (state.tab === 'publish') publish.load();
    }
    else if (root.querySelector('.shell')) {
      resetSession();
      renderLogin();
    }
  };
  window.onNativeBack = () => {
    if (document.querySelector('.overlay')) {
      closeSheet();
      return true;
    }
    if (state.setup) {
      finishSetup();
      return true;
    }
    if (root.querySelector('.shell')) {
      if (state.tab === 'chats' && chats.back()) return true;
      if (state.tab === 'settings' && settings.back()) return true;
      if (state.tab === 'publish' && publish.back()) return true;
      if (state.tab !== 'rides' || state.view !== 'new') {
        state.tab = 'rides';
        state.view = 'new';
        render();
        return true;
      }
    }
    return false;
  };

  setInterval(() => {
    if (!document.hidden && !state.hidden && device().loggedIn) load();
  }, 30000);

  function typing() {
    const el = document.activeElement;
    return Boolean(el && ['INPUT', 'TEXTAREA'].includes(el.tagName) && root.contains(el));
  }

  const shared = {
    h, icon, button, toggle, segments, toast, sheet, closeSheet, native, api, secure, local, clock, device, savedMark,
    pref, setPref, applySize, render, load, layout, toggleSpeech, voiceHelp, speak, composeSpeech, rideCard,
    linkText: (text) => links.nodes(text),
    openLink: (url) => links.open(url),
    chatList: () => chats.list(),
    hiddenChats: () => chats.hiddenAlways(),
    hideChat: (id, name, on) => chats.hideAlways(id, name, on),
    chatTitle: (chat) => chats.chatTitle(chat),
    secure: (op, args) => secure(op, args),
    sendFile: (chat, caption, onProgress, source) => sendFile(chat, caption, onProgress, source),
    chatsPaired: () => chats.isPaired(),
    me: () => state.me,
    // הנסיעה שביקשת מהסדרן הזה בשלוש השעות האחרונות (לתשובות המהירות בצ'אט)
    rideForChat(phone) {
      if (!phone) return null;
      const fresh = (r) => Date.now() - (r.requestedAt || r.at) < 3 * 60 * 60 * 1000;
      return state.mine.find((r) => String(r.contact) === String(phone) && ['requested', 'got'].includes(r.status) && fresh(r)) || null;
    },
    // דקות נסיעה משוערות עד האיסוף. רק כשהכתובת זוהתה והמיקום דלוק
    etaFor(ride) {
      if (!ride?.pickup || ride.pickup.approx) return null;
      const km = native.distance(ride.pickup.lat, ride.pickup.lng);
      return km >= 0 ? etaMinutes(km) : null;
    },
    updateSheet: (update) => updateSheet(update),
    // בורר קבוצות אחיד, לקבלת נסיעות ולרשימות הפצה: חיפוש, ושורה לכל קבוצה עם מתג (ועוד כפתור אם צריך)
    groupPicker({ groups, isOn, onToggle, note = () => '', extra = null, empty = 'אין קבוצות', query = '', onQuery = null, hide = null }) {
      const box = h('div', { className: 'group-list group-pick' });
      let q = query;
      const draw = () => {
        const found = groups.filter((g) => (!q || nameMatches(g.name, q)) && !(hide && hide(g)));
        box.replaceChildren(...(found.length ? found.map((g) => {
          const text = note(g);
          return h('div', { className: 'item' },
            h('div', null, g.name, text ? h('p', { className: 'muted' }, text) : null),
            extra ? extra(g, draw) : null,
            toggle(isOn(g), async () => {
              await onToggle(g);
              draw();
            }, g.name));
        }) : [h('p', { className: 'muted' }, empty)]));
      };
      const search = h('input', { placeholder: 'חפש קבוצה', value: q, autocomplete: 'off' });
      search.setAttribute('aria-label', 'חפש קבוצה');
      search.oninput = () => {
        q = search.value;
        if (onQuery) onQuery(q);
        draw();
      };
      draw();
      return { search, list: box, redraw: draw };
    },
    // צ'אט באפליקציה עם מי שביקש נסיעה שהפצת (לא בוואטסאפ החיצוני)
    openPerson: (jobId, n) => chats.openPerson(jobId, n),
    // הגדרות > תשלום ועמלה: אותו חלון של לשונית ההפצה
    openPayments: () => publish.paymentSheet(),
    tgKeys,
    TG_KEYS_DEFAULT,
    TG_KEYS_MAX,
    // פותח מסך הגדרות מסוים (למשל עריכת הכפתורים מתוך הצ'אט)
    openSettings(name) {
      state.tab = 'settings';
      settings.go(name);
    },
    isTab: (tab) => state.tab === tab && !state.hidden && Boolean(root.querySelector('.shell')),
    // מסך של לשונית מתעדכן רק כשהיא פתוחה ולא באמצע הקלדה
    refreshTab(tab) {
      if (state.tab === tab && root.querySelector('.shell') && !typing()) render();
      else if (root.querySelector('.shell')) reportSearching();
    },
    // מונה וכפתור חיוג ללקוח במסכים שמחוץ לצ'אט
    changed() {
      const shell = root.querySelector('.shell');
      if (!shell) return;
      if (state.tab === 'rides' && !typing()) render();
      else shell.querySelector('nav').replaceChildren(...navButtons());
    },
    goChats() {
      state.tab = 'chats';
      render();
    },
    // הגדרות > אישורים: מסך הפתיחה שוב
    openSetup() {
      state.setup = true;
      render();
    },
    chatsOff: () => chats.confirmOff(),
    async logout() {
      await api('POST', '/logout');
      resetSession();
      renderLogin();
    },
  };
  shared.wa = window.createWaEditor(shared);
  const chats = window.createChats(shared);
  const settings = window.createSettings(shared);
  const log = window.createLog(shared);
  const publish = window.createPublish(shared);

  // תשובה מחלון האישור של המערכת: מסך הפתיחה מתעדכן מיד
  const afterMic = window.onNativeMic;
  window.onNativeMic = (allowed) => {
    if (afterMic) afterMic(allowed);
    if (state.setup) render();
  };
  const afterContacts = window.onNativeContacts;
  window.onNativeContacts = () => {
    if (afterContacts) afterContacts();
    if (state.setup) render();
  };

  start();
})();

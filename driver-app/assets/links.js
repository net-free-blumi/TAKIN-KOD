// קישורים לחיצים בתוך טקסט: נסיעות, צ'אטים, הודעות קבוצה ופניות.
window.createLinks = function createLinks(ctx) {
  'use strict';

  const { h, native, openPhone } = ctx;

  // תווי כיוון נסתרים שוואטסאפ וטלגרם מדביקים לטקסט
  const HIDDEN = '\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069';
  const REST = `[^\\s<>"${HIDDEN}]`;
  // כתובת מלאה, או כתובת בלי https (wa.me/..., example.co.il). לא חלק ממייל או ממילה
  const LINK = new RegExp(
    `(^|[^\\w@./-])(https?://${REST}+|(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:com|co\\.il|org\\.il|me|net|org|il|gl|ly|io|app|info|link|to|tv|be)(?![\\w@.-]*@|[\\w-])(?::\\d+)?(?:[/?#]${REST}*)?)`, 'gi');

  // פיסוק וסימני הדגשה שנדבקו לסוף הקישור לא שייכים אליו
  function trimEnd(url) {
    let out = url;
    for (;;) {
      const next = out.replace(/(?:[.,;:!?'"׳״*|]|__+|~~+)$/, '');
      const closer = next.slice(-1);
      const open = { ')': '(', ']': '[' }[closer];
      const cut = open && next.split(closer).length > next.split(open).length ? next.slice(0, -1) : next;
      if (cut === out) return out;
      out = cut;
    }
  }

  /** [{ text }, { text, url }, ...] */
  function split(value) {
    const text = String(value || '');
    const parts = [];
    let from = 0;
    LINK.lastIndex = 0;
    for (let m = LINK.exec(text); m; m = LINK.exec(text)) {
      const start = m.index + m[1].length;
      const link = trimEnd(m[2]);
      const url = /^https?:\/\//i.test(link) ? link.replace(/^http/i, (x) => x.toLowerCase()) : `https://${link}`;
      if (/^https?:\/\/[^/?#]+\.[^/?#]/i.test(url)) {
        if (start > from) parts.push({ text: text.slice(from, start) });
        parts.push({ text: link, url });
        from = start + link.length;
      }
      LINK.lastIndex = Math.max(start + link.length, m.index + 1);
    }
    if (from < text.length) parts.push({ text: text.slice(from) });
    return parts;
  }

  // קישור לשיחת וואטסאפ עם מספר: { phone, text }. הזמנה לקבוצה או ערוץ: null
  function whatsappChat(url) {
    let u;
    try {
      u = new URL(url);
    } catch {
      return null;
    }
    const host = u.hostname.replace(/^www\./, '');
    const raw = host === 'wa.me' ? /^\/((?:\+|%2B)?[\d-]+)\/?$/i.exec(u.pathname)?.[1]
      : ['api.whatsapp.com', 'web.whatsapp.com', 'whatsapp.com'].includes(host) && /^\/send\/?$/.test(u.pathname) ? u.searchParams.get('phone') : '';
    const phone = String(raw || '').replace(/^%2B/i, '').replace(/\D/g, '').replace(/^00/, '').replace(/^0(?=\d{8,9}$)/, '972');
    return /^[1-9]\d{8,14}$/.test(phone) ? { phone, text: (u.searchParams.get('text') || '').slice(0, 4000) } : null;
  }

  // וואטסאפ עם מספר נפתח בצ'אט של האפליקציה. רק אם אי אפשר שם, בחוץ
  async function open(url) {
    const chat = whatsappChat(url);
    if (chat && await openPhone(chat.phone, chat.text)) return;
    // כתובת עם עברית או רווחים מקודדת, כדי שהטלפון יקבל כתובת תקינה
    let safe = url;
    try {
      safe = new URL(url).href;
    } catch { /* נשאר כמו שנכתב */ }
    if (native.openWeb) native.openWeb(safe);
    else if (native.openClaimLink) native.openClaimLink(safe);
  }

  /** מחזיר תוכן ל-h(): טקסט רגיל, וקישורים שנפתחים בלחיצה. clean רץ רק על הטקסט, לא על הקישורים */
  function nodes(value, clean = (t) => t) {
    return split(value).map((part) => {
      if (!part.url) return clean(part.text);
      const a = h('a', { href: part.url, className: 'text-link', dir: 'ltr' }, part.text);
      a.onclick = (event) => {
        event.preventDefault();
        // לא פותח את חלון הנסיעה ולא מרחיב את הטקסט
        event.stopPropagation();
        open(part.url);
      };
      return a;
    });
  }

  return { nodes, split, open, whatsappChat };
};

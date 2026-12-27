// חיבור הוואטסאפ של הנהג לשרת מתוך האפליקציה: מקבלים קוד ומקלידים אותו בוואטסאפ באותו טלפון.
// הקובץ לא נכלל בגרסת החנות (build.mjs --store), ואז המסך והכפתורים פשוט לא קיימים.
window.createWaLink = function createWaLink(ctx) {
  'use strict';

  const { h, button, toast, native, api } = ctx;
  const POLL_MS = 2500;
  const POLL_ERROR_MS = 6000;
  let open = false;
  let link = null; // { state, code, expiresIn, error }
  let error = '';
  let timer = null;

  function apply(body) {
    const wasLinked = link?.state === 'connected';
    link = body.link;
    if (link.state === 'connected' && ctx.me() && !ctx.me().whatsappLinked) ctx.me().whatsappLinked = true;
    if (link.state === 'connected' && !wasLinked) ctx.load();
  }

  async function refresh() {
    clearTimeout(timer);
    let wait = POLL_MS;
    const before = JSON.stringify([link, error]);
    try {
      apply(await api('GET', '/whatsapp'));
      error = '';
    } catch (err) {
      error = err.message;
      wait = POLL_ERROR_MS;
    }
    if (!open) return;
    if (JSON.stringify([link, error]) !== before) ctx.render();
    clearTimeout(timer);
    if (link?.state !== 'connected') timer = setTimeout(refresh, wait);
  }

  async function start(fresh) {
    error = '';
    try {
      apply(await api('POST', '/whatsapp', { fresh }));
    } catch (err) {
      error = err.message;
    }
    ctx.render();
    clearTimeout(timer);
    timer = setTimeout(refresh, POLL_MS);
  }

  const pretty = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

  function codeView() {
    return [
      h('h2', null, 'הקוד שלך'),
      h('p', { className: 'wa-code', dir: 'ltr' }, pretty(link.code)),
      button('📋 העתק את הקוד', () => {
        native.copy(link.code);
        toast('הקוד הועתק. עכשיו מדביקים אותו בוואטסאפ');
      }, 'primary wide'),
      h('ol', { className: 'wa-steps' },
        h('li', null, 'בוואטסאפ מגיעה התראה על קישור מכשיר. לוחצים עליה ומדביקים את הקוד.'),
        h('li', null, 'לא הגיעה? בוואטסאפ: ⋮ למעלה, "מכשירים מקושרים", "קישור מכשיר", ואז "קישור באמצעות מספר טלפון".'),
        h('li', null, 'חוזרים לכאן. המסך מתעדכן לבד.')),
      h('p', { className: 'muted' }, 'הקוד תקף לכמה דקות. קוד חדש מבטל את הקודם, ולכן לא מבקשים עוד אחד באמצע.'),
      button('קבל קוד חדש', () => start(true), 'link wide'),
    ];
  }

  function screen() {
    const box = (...content) => h('section', { className: 'section' }, content, error ? h('p', { className: 'error' }, error) : null);
    if (!link) return [box(h('p', { className: 'muted' }, error ? '' : 'בודק את החיבור...'))];
    if (link.state === 'connected') {
      return [box(h('p', { className: 'ok' }, '✅ הוואטסאפ מקושר'), h('p', { className: 'muted' }, 'נסיעות מהקבוצות שלך מגיעות לכאן, ואפשר לשלוח "ת" ולהפיץ.'))];
    }
    if (link.state === 'reconnecting') {
      return [box(h('h2', null, 'מתחבר...'), h('p', { className: 'muted' }, 'הוואטסאפ מקושר והחיבור חוזר לבד. אין צורך בקוד חדש.'))];
    }
    if (link.state === 'starting') {
      return [box(h('h2', null, 'מכין קוד...'), h('p', { className: 'muted' }, 'זה לוקח עד חצי דקה.'))];
    }
    if (link.code) return [box(codeView())];
    return [box(
      h('h2', null, link.state === 'logged_out' ? 'הוואטסאפ נותק מהטלפון' : 'חיבור הוואטסאפ שלך'),
      h('p', null, 'כדי לקבל נסיעות מהקבוצות שלך ולשלוח "ת", מקשרים את הוואטסאפ פעם אחת. הכול מכאן, בלי מחשב.'),
      h('p', { className: 'muted' }, 'השרת מתחבר כמכשיר מקושר, כמו וואטסאפ ווב. אפשר לנתק בכל רגע בוואטסאפ, תחת "מכשירים מקושרים".'),
      link.error ? h('p', { className: 'error' }, link.error) : null,
      button(link.error ? 'נסה שוב' : 'קבל קוד חיבור', () => start(false), 'primary wide'))];
  }

  return {
    screen,
    enter() {
      open = true;
      link = null;
      error = '';
      refresh();
    },
    leave() {
      open = false;
      clearTimeout(timer);
    },
  };
};

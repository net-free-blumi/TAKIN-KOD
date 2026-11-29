import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, RefreshCw, Send, Lock, Unlock, Search, MessageCircle } from 'lucide-react';
import { SupportData, SupportTicket, getSupport, replySupport, setSupportStatus, markSupportSeen } from '../services/api.ts';

// פניות של נהגים: הנהג כותב מהאפליקציה, והמנהל רואה כאן ועונה.
// התשובה מגיעה לנהג באפליקציה ובוואטסאפ. אפשר לענות גם מוואטסאפ: בציטוט, או "ענה 1001 ..."
interface SupportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUnreadChange?: (n: number) => void;
}

type Filter = 'active' | 'open' | 'answered' | 'closed' | 'all';

const STATUS_LABEL: Record<SupportTicket['status'], string> = { open: 'מחכה לתשובה', answered: 'נענתה', closed: 'סגורה' };
const STATUS_STYLE: Record<SupportTicket['status'], string> = {
  open: 'bg-amber-950/60 text-amber-300 border-amber-500/40',
  answered: 'bg-emerald-950/60 text-emerald-300 border-emerald-500/40',
  closed: 'bg-slate-800/60 text-slate-300 border-slate-500/40',
};

const localPhone = (p: string) => {
  const d = String(p || '').replace(/\D/g, '');
  const l = d.startsWith('972') ? `0${d.slice(3)}` : d;
  return /^05\d{8}$/.test(l) ? `${l.slice(0, 3)}-${l.slice(3)}` : l;
};
const when = (ms: number) =>
  new Date(ms).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

const btn = 'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';

export const SupportModal: React.FC<SupportModalProps> = ({ isOpen, onClose, onUnreadChange }) => {
  const [data, setData] = useState<SupportData | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [filter, setFilter] = useState<Filter>('active');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const threadRef = useRef<HTMLDivElement>(null);

  const apply = (next: SupportData) => {
    setData(next);
    onUnreadChange?.(next.unread || 0);
  };

  const load = async () => {
    setBusy(true);
    setError('');
    try {
      apply(await getSupport());
    } catch (e: any) {
      setError(e?.message || 'שגיאה בטעינת הפניות');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [isOpen]);

  const tickets = useMemo(() => {
    const q = query.trim();
    return (data?.tickets || []).filter((t) => {
      if (filter === 'active' && t.status === 'closed') return false;
      if (filter !== 'active' && filter !== 'all' && t.status !== filter) return false;
      if (!q) return true;
      return String(t.id).includes(q) || (t.name || '').includes(q) || localPhone(t.phone).replace('-', '').includes(q.replace(/\D/g, '') || '~') || t.messages.some((m) => m.text.includes(q));
    });
  }, [data, filter, query]);

  const open = data?.tickets.find((t) => t.id === openId) || null;

  useEffect(() => {
    if (!open) return;
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight });
    if (open.unread) {
      markSupportSeen(open.id).then((r) => {
        onUnreadChange?.(r.unread || 0);
        setData((d) => (d ? { ...d, unread: r.unread, tickets: d.tickets.map((t) => (t.id === open.id ? { ...t, unread: 0 } : t)) } : d));
      }).catch(() => {});
    }
  }, [openId, open?.messages.length]);

  if (!isOpen) return null;

  const send = async (close: boolean) => {
    if (!open || draft.trim().length < 2) return;
    setBusy(true);
    setError('');
    try {
      const r = await replySupport(open.id, draft.trim(), close);
      apply(r);
      setDraft('');
      setNotice(r.whatsapp ? `✅ התשובה לפנייה #${open.id} נשלחה לנהג באפליקציה ובוואטסאפ` : `✅ נשמר באפליקציה. בוואטסאפ לא נשלח (הבוט לא מחובר?)`);
    } catch (e: any) {
      setError(e?.message || 'התשובה לא נשלחה');
    } finally {
      setBusy(false);
    }
  };

  const setStatus = async (status: SupportTicket['status']) => {
    if (!open) return;
    setBusy(true);
    try {
      apply(await setSupportStatus(open.id, status));
      setNotice(status === 'closed' ? `🔒 פנייה #${open.id} נסגרה` : `פנייה #${open.id} נפתחה שוב`);
    } catch (e: any) {
      setError(e?.message || 'שגיאה');
    } finally {
      setBusy(false);
    }
  };

  const counts = {
    open: data?.tickets.filter((t) => t.status === 'open').length || 0,
    answered: data?.tickets.filter((t) => t.status === 'answered').length || 0,
    closed: data?.tickets.filter((t) => t.status === 'closed').length || 0,
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" dir="rtl" onClick={onClose}>
      <div className="bg-[#0f1824] border border-[#233348] rounded-2xl w-full max-w-5xl h-[90vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#233348]">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-5 h-5 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">פניות נהגים</h2>
            {data?.unread ? <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-xs font-bold">{data.unread} חדשות</span> : null}
          </div>
          <div className="flex items-center gap-2">
            <button className={`${btn} border-[#233348] text-slate-300 hover:bg-[#16233a]`} onClick={load} disabled={busy} title="רענון">
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            </button>
            <button className={`${btn} border-[#233348] text-slate-300 hover:bg-[#16233a]`} onClick={onClose} title="סגור">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {error && <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-rose-950/60 border border-rose-500/40 text-rose-200 text-sm">{error}</div>}
        {notice && <div className="mx-4 mt-3 px-3 py-2 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-emerald-200 text-sm">{notice}</div>}

        <div className="flex-1 grid grid-cols-1 md:grid-cols-[320px_1fr] min-h-0">
          {/* רשימת הפניות */}
          <div className={`border-l border-[#233348] flex flex-col min-h-0 ${open ? 'hidden md:flex' : 'flex'}`}>
            <div className="p-3 space-y-2 border-b border-[#233348]">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-500 absolute right-2.5 top-2.5" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="חיפוש: מספר פנייה, שם, טלפון, טקסט"
                  className="w-full bg-[#0b121c] border border-[#233348] rounded-lg pr-8 pl-2 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500/60"
                />
              </div>
              <div className="flex flex-wrap gap-1">
                {([['active', `פתוחות (${counts.open + counts.answered})`], ['open', `מחכות (${counts.open})`], ['answered', `נענו (${counts.answered})`], ['closed', `סגורות (${counts.closed})`], ['all', 'הכול']] as [Filter, string][]).map(([key, label]) => (
                  <button key={key} onClick={() => setFilter(key)} className={`${btn} ${filter === key ? 'bg-emerald-600 border-emerald-500 text-white' : 'border-[#233348] text-slate-300 hover:bg-[#16233a]'}`}>{label}</button>
                ))}
              </div>
            </div>
            <div className="flex-1 overflow-y-auto">
              {!data && busy && <p className="p-4 text-slate-400 text-sm">טוען...</p>}
              {data && !tickets.length && <p className="p-4 text-slate-400 text-sm">אין פניות כאן.</p>}
              {tickets.map((t) => (
                <button
                  key={t.id}
                  onClick={() => { setOpenId(t.id); setDraft(''); setNotice(''); }}
                  className={`w-full text-right px-3 py-2.5 border-b border-[#1a2638] hover:bg-[#16233a] cursor-pointer ${openId === t.id ? 'bg-[#16233a]' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white text-sm">#{t.id} · {t.name || 'נהג'}</span>
                    {t.unread ? <span className="px-1.5 rounded-full bg-rose-600 text-white text-[11px] font-bold">{t.unread}</span> : null}
                  </div>
                  <div className="text-xs text-slate-400 truncate">{t.messages.at(-1)?.from === 'admin' ? 'אתה: ' : ''}{t.messages.at(-1)?.text}</div>
                  <div className="flex items-center gap-2 mt-1">
                    <span className={`px-1.5 py-0.5 rounded border text-[10px] ${STATUS_STYLE[t.status]}`}>{STATUS_LABEL[t.status]}</span>
                    <span className="text-[11px] text-slate-500">{when(t.updatedAt)}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* הפנייה הפתוחה */}
          <div className={`flex flex-col min-h-0 ${open ? 'flex' : 'hidden md:flex'}`}>
            {!open ? (
              <div className="flex-1 flex items-center justify-center text-slate-500 text-sm p-6 text-center">
                בחר פנייה מהרשימה.<br />אפשר לענות גם מוואטסאפ: בציטוט להודעה של הבוט, או "ענה 1001" ואחריו התשובה.
              </div>
            ) : (
              <>
                <div className="px-4 py-2.5 border-b border-[#233348] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <button className="md:hidden text-xs text-emerald-400 ml-2 cursor-pointer" onClick={() => setOpenId(null)}>→ כל הפניות</button>
                    <span className="font-bold text-white">פנייה #{open.id} · {open.name || 'נהג'}</span>
                    <span className="text-xs text-slate-400 mr-2 font-mono">{localPhone(open.phone)}</span>
                    {open.appVersion && <span className="text-xs text-slate-500 mr-2">אפליקציה {open.appVersion}</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded border text-xs ${STATUS_STYLE[open.status]}`}>{STATUS_LABEL[open.status]}</span>
                    {open.status === 'closed' ? (
                      <button className={`${btn} border-[#233348] text-slate-300 hover:bg-[#16233a]`} onClick={() => setStatus('open')} disabled={busy}><Unlock className="w-3.5 h-3.5" />פתח שוב</button>
                    ) : (
                      <button className={`${btn} border-[#233348] text-slate-300 hover:bg-[#16233a]`} onClick={() => setStatus('closed')} disabled={busy}><Lock className="w-3.5 h-3.5" />סגור</button>
                    )}
                  </div>
                </div>
                <div ref={threadRef} className="flex-1 overflow-y-auto p-4 space-y-2 bg-[#0b121c]">
                  {open.messages.map((m, i) => (
                    <div key={i} className={`flex ${m.from === 'admin' ? 'justify-start' : 'justify-end'}`}>
                      <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap ${m.from === 'admin' ? 'bg-emerald-800/70 text-white' : 'bg-[#1c2a3f] text-slate-100'}`}>
                        <div className="text-[11px] opacity-70 mb-0.5">{m.from === 'admin' ? `אתה${m.via === 'whatsapp' ? ' (מוואטסאפ)' : ''}` : open.name || 'הנהג'}</div>
                        {m.text}
                        <div className="text-[10px] opacity-60 mt-1 text-left">{when(m.at)}</div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="p-3 border-t border-[#233348] space-y-2">
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    rows={3}
                    maxLength={1500}
                    placeholder="התשובה לנהג. תגיע אליו באפליקציה ובוואטסאפ."
                    className="w-full bg-[#0b121c] border border-[#233348] rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-emerald-500/60"
                    onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(false); }}
                  />
                  <div className="flex flex-wrap gap-2 justify-end">
                    <button className={`${btn} border-[#233348] text-slate-200 hover:bg-[#16233a]`} onClick={() => send(true)} disabled={busy || draft.trim().length < 2}>
                      <Lock className="w-3.5 h-3.5" />שלח וסגור
                    </button>
                    <button className={`${btn} bg-emerald-600 border-emerald-500 text-white hover:bg-emerald-500`} onClick={() => send(false)} disabled={busy || draft.trim().length < 2}>
                      <Send className="w-3.5 h-3.5 -rotate-90" />שלח תשובה
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

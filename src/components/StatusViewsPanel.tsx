import React, { useCallback, useEffect, useState } from 'react';
import { Eye, RefreshCw, ChevronDown, ChevronUp, Trash2 } from 'lucide-react';
import { fetchStatusPosts, deleteStatusApi, StatusPost } from '../services/api.ts';
import { askConfirm } from './ConfirmDialog';

// הסטטוסים של הבוט (עד 30 יום): 24 השעות האחרונות למעלה, ימים קודמים בלחיצה. כמה צפו ומי
const KIND: Record<string, string> = { text: '📝 טקסט', image: '🖼️ תמונה', video: '🎬 סרטון', audio: '🎙️ הקלטה' };
const when = (ms: number) =>
  new Date(ms).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

// יום לפי שעון ישראל: מפתח למיון (2026-12-01) ותווית ("יום שלישי, 1.12" / "אתמול, 1.12")
const dayKey = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const dayLabel = (ms: number) => {
  const date = new Date(ms).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric' });
  const yesterday = dayKey(Date.now() - 24 * 60 * 60 * 1000) === dayKey(ms);
  const weekday = new Date(ms).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'long' });
  return `${yesterday ? 'אתמול' : weekday}, ${date}`;
};

export function StatusViewsPanel({ refreshKey = 0 }: { refreshKey?: number }) {
  const [posts, setPosts] = useState<StatusPost[]>([]);
  const [contacts, setContacts] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const remove = async (p: StatusPost) => {
    if (!(await askConfirm(p.deletedAt ? 'למחוק שוב?' : 'למחוק את הסטטוס?', { danger: true, yes: 'כן, למחוק' }))) return;
    setDeleting(p.id);
    setMsg('');
    const r = await deleteStatusApi(p.id);
    setDeleting(null);
    setMsg(r.ok ? '🗑️ נשלחה מחיקה לוואטסאפ. אם הסטטוס עדיין מופיע אחרי דקה - לחץ "מחק שוב"' : `⚠️ ${r.error || 'המחיקה נכשלה'}`);
    load();
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetchStatusPosts();
      setPosts(r.posts);
      setContacts(r.contacts);
    } catch {
      // לא קריטי: פשוט לא מציגים
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    // צפיות מתעדכנות כמעט מיד: בדיקה כל 5 שניות כשהדף פתוח ומוצג
    const t = setInterval(() => { if (!document.hidden) load(); }, 5000);
    return () => clearInterval(t);
  }, [load, refreshKey]);

  // 24 השעות האחרונות למעלה; מתחת - ימים קודמים (7 הימים האחרונים תמיד, וימים ישנים יותר רק אם היו בהם סטטוסים)
  const DAY = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const recent = posts.filter((p) => now - p.at < DAY);
  const days = (() => {
    const map = new Map<string, { key: string; label: string; posts: StatusPost[] }>();
    const add = (ms: number) => {
      const key = dayKey(ms);
      if (!map.has(key)) map.set(key, { key, label: dayLabel(ms), posts: [] });
      return map.get(key)!;
    };
    for (let i = 1; i <= 7; i++) add(now - i * DAY);
    for (const p of posts) if (now - p.at >= DAY) add(p.at).posts.push(p);
    return [...map.values()].sort((a, b) => (a.key < b.key ? 1 : -1));
  })();

  const row = (p: StatusPost) => (
    <div key={p.id} className={`rounded-lg border ${p.live ? 'border-emerald-500/30 bg-emerald-950/10' : 'border-[#1b2737] bg-[#0b111a] opacity-80'}`}>
      <button type="button" onClick={() => setOpen(open === p.id ? null : p.id)} className="w-full flex items-center justify-between gap-2 px-2.5 py-2 text-right cursor-pointer">
        <div className="min-w-0">
          <div className="text-xs text-slate-200 truncate">
            {KIND[p.kind] || p.kind} {p.preview ? `· ${p.preview}` : ''}
          </div>
          <div className="text-[10px] text-slate-500">
            {when(p.at)} · {p.deletedAt ? `🗑️ נמחק ב-${when(p.deletedAt)}` : p.live ? 'באוויר עכשיו' : 'פג (עברו 24 שעות)'} · {p.source === 'phone' ? 'הועלה מהטלפון' : `הוצג ל-${p.audience.toLocaleString('en')}`}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold flex items-center gap-1">
            <Eye className="w-3 h-3" /> {p.views}
          </span>
          {(p.live || (p.deletedAt && now - p.at < DAY)) && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => { e.stopPropagation(); if (!deleting) remove(p); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); remove(p); } }}
              className="p-1 rounded-md text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
              title={p.deletedAt ? 'מחק שוב (אם עדיין מופיע בוואטסאפ)' : 'מחק את הסטטוס'}
            >
              {deleting === p.id ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : p.deletedAt ? <span className="text-[10px] font-semibold">מחק שוב</span> : <Trash2 className="w-3.5 h-3.5" />}
            </span>
          )}
          {open === p.id ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
        </div>
      </button>
      {open === p.id && (
        <div className="px-2.5 pb-2 border-t border-[#1b2737]">
          {p.viewers.length ? (
            <ul className="pt-1.5 grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-0.5">
              {p.viewers.map((v, i) => (
                <li key={i} className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 truncate">{v.name || (v.phone ? v.phone.replace(/^972/, '0') : 'איש קשר')}</span>
                  <span className="text-slate-500 shrink-0 mr-2">{when(v.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="pt-1.5 text-[11px] text-slate-500">עוד אף אחד לא צפה</p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="bg-[#0e1622] border border-[#213247] rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
          <Eye className="w-4 h-4 text-emerald-400" /> הסטטוסים שלי וכמה צפו
        </span>
        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <span>{contacts.toLocaleString('en')} אנשי קשר ידועים</span>
          <button type="button" onClick={load} className="text-slate-400 hover:text-white cursor-pointer" title="רענון">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>
      {msg && <p className="text-[11px] text-slate-300">{msg}</p>}
      {!posts.length ? (
        <p className="text-[11px] text-slate-500">אין סטטוסים ב-30 הימים האחרונים</p>
      ) : (
        <div className="space-y-2 max-h-[30rem] overflow-y-auto custom-scrollbar">
          <div className="text-[11px] font-semibold text-emerald-300">24 השעות האחרונות</div>
          {recent.length ? <div className="space-y-1.5">{recent.map(row)}</div> : <p className="text-[11px] text-slate-500">לא הועלו סטטוסים ב-24 השעות האחרונות</p>}
          <div className="text-[11px] font-semibold text-slate-400 pt-1">ימים קודמים</div>
          <div className="space-y-1">
            {days.map((d) => {
              const views = d.posts.reduce((n, p) => n + p.views, 0);
              const isOpen = openDay === d.key;
              return (
                <div key={d.key} className="rounded-lg border border-[#1b2737] bg-[#0b111a]">
                  <button type="button" disabled={!d.posts.length} onClick={() => setOpenDay(isOpen ? null : d.key)} className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-right ${d.posts.length ? "cursor-pointer" : "cursor-default opacity-60"}`}>
                    <span className="text-xs text-slate-300">{d.label}</span>
                    <span className="flex items-center gap-2 text-[11px] text-slate-500">
                      {d.posts.length ? <>{d.posts.length} סטטוסים · <Eye className="w-3 h-3" /> {views}</> : "אין סטטוסים"}
                      {d.posts.length > 0 && (isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />)}
                    </span>
                  </button>
                  {isOpen && <div className="px-1.5 pb-1.5 space-y-1.5">{d.posts.map(row)}</div>}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

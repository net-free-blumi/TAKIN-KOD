import React, { useEffect, useMemo, useState } from 'react';
import { X, RefreshCw, Search, History } from 'lucide-react';
import type { ApprovedUser } from '../types.ts';
import { fetchRecentRidesApi, RecentRide } from '../services/api.ts';

// 50 הנסיעות האחרונות שהגיעו לנהג מהחיפוש שלו: איזה חיפוש תפס כל אחת ולמה,
// כדי לראות אם הוא מקבל נסיעות מיותרות
interface Props {
  drivers: ApprovedUser[];
  initialPhone?: string;
  onClose: () => void;
}

const STATUS: Record<string, string> = {
  new: 'הגיעה',
  requested: 'ביקש',
  got: 'קיבל',
  done: 'בוצעה',
  missed: 'לא קיבל',
};

const timeText = (at: number) =>
  new Date(at).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

export function RecentRidesPanel({ drivers, initialPhone, onClose }: Props) {
  const list = useMemo(
    () => drivers.filter((d) => d.role !== 'admin' || d.phone === initialPhone).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'he')),
    [drivers, initialPhone],
  );
  const [phone, setPhone] = useState(initialPhone || list[0]?.phone || '');
  const [rides, setRides] = useState<RecentRide[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);

  const load = async () => {
    if (!phone) return;
    setLoading(true);
    setError('');
    try {
      setRides(await fetchRecentRidesApi(phone));
    } catch (err: any) {
      setRides([]);
      setError(err?.message || 'הטעינה נכשלה');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [phone]);

  const shown = useMemo(() => {
    const q = query.trim();
    if (!q) return rides;
    return rides.filter((r) => [r.text, r.group, r.search, r.reason, r.from, r.to].some((v) => v && v.includes(q)));
  }, [rides, query]);

  // סיכום לפי החיפוש שתפס: כמה נסיעות הגיעו מכל חיפוש
  const bySearch = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rides) counts.set(r.search || 'לא ידוע', (counts.get(r.search || 'לא ידוע') || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [rides]);

  return (
    <div className="fixed inset-0 z-[120] bg-black/70 flex items-center justify-center p-2 sm:p-4" onClick={onClose}>
      <div
        className="bg-[#0e1622] border border-[#23354d] w-full max-w-3xl rounded-2xl shadow-2xl flex flex-col max-h-[94vh] overflow-hidden select-text"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-[#1c2a3d] bg-[#121c2b] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-teal-400" />
            <div>
              <h2 className="text-base font-bold text-white">50 הנסיעות האחרונות של נהג</h2>
              <p className="text-xs text-slate-400">מה הגיע לו מהחיפוש, איזה חיפוש תפס כל נסיעה ולמה</p>
            </div>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-lg bg-[#182333] hover:bg-[#202f45] border border-slate-700/50 flex items-center justify-center text-slate-300 cursor-pointer" aria-label="סגור">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 border-b border-[#1c2a3d] flex flex-wrap items-center gap-2">
          <select
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="flex-1 min-w-[180px] bg-[#090e17] border border-[#23354d] rounded-lg px-2.5 py-2 text-sm text-white"
            aria-label="בחירת נהג"
          >
            {!list.length && <option value="">אין נהגים</option>}
            {list.map((d) => (
              <option key={d.phone} value={d.phone}>{d.name || 'נהג'} · {d.phone.replace(/^972/, '0')}</option>
            ))}
          </select>
          <div className="relative flex-1 min-w-[150px]">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="סינון לפי טקסט, קבוצה או חיפוש"
              className="w-full bg-[#090e17] border border-[#23354d] rounded-lg pr-8 pl-2.5 py-2 text-sm text-white placeholder:text-slate-500"
            />
          </div>
          <button onClick={load} disabled={loading} className="px-3 py-2 rounded-lg bg-[#182333] hover:bg-[#202f45] border border-slate-700/50 text-xs text-slate-200 flex items-center gap-1.5 cursor-pointer">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> רענן
          </button>
        </div>

        {bySearch.length > 0 && (
          <div className="px-3 pt-3 flex flex-wrap gap-1.5 text-[11px]">
            {bySearch.map(([search, n]) => (
              <button
                key={search}
                type="button"
                onClick={() => setQuery(search === 'לא ידוע' ? '' : search)}
                className="px-2 py-1 rounded-full bg-teal-500/10 border border-teal-500/30 text-teal-200 cursor-pointer"
                title="סנן לפי החיפוש הזה"
              >
                {search} · {n}
              </button>
            ))}
          </div>
        )}

        <div className="p-3 overflow-y-auto space-y-2 flex-1">
          {error && <p className="text-sm text-rose-300">{error}</p>}
          {!error && !loading && !shown.length && (
            <p className="text-sm text-slate-400 text-center py-8">{rides.length ? 'אין נסיעות שמתאימות לסינון' : 'עוד לא הגיעו נסיעות לנהג הזה'}</p>
          )}
          {shown.map((r) => (
            <div key={r.id} className={`rounded-xl border p-3 space-y-1.5 ${r.removed ? 'border-slate-800 opacity-60' : 'border-[#213247] bg-[#131d2b]'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-300 font-semibold">
                  {r.source === 'telegram' ? '✈️ ' : ''}{r.group || 'קבוצה'}{r.dispatcher ? ` · ${r.dispatcher}` : ''}
                </span>
                <span className="text-slate-500 font-mono">{timeText(r.at)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {r.from && r.to && r.from !== r.to && <span className="font-bold text-white">{r.from} ← {r.to}</span>}
                {r.price ? <span className="text-amber-300 font-bold">₪{r.price}</span> : null}
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">{STATUS[r.status] || r.status}{r.removed ? ' · נמחקה' : ''}</span>
              </div>
              <button
                type="button"
                onClick={() => setOpen(open === r.id ? null : r.id)}
                className={`block w-full text-right text-xs text-slate-300 whitespace-pre-wrap cursor-pointer ${open === r.id ? '' : 'line-clamp-2'}`}
              >
                {r.text}
              </button>
              {(r.search || r.reason) && (
                <div className="text-[11px] text-slate-400 border-t border-[#213247] pt-1.5">
                  {r.search && <span>🔎 <strong className="text-teal-300">{r.search}</strong></span>}
                  {r.reason && <span className="block">למה: {r.reason}</span>}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="px-4 py-2 border-t border-[#1c2a3d] text-[11px] text-slate-500">
          {rides.length ? `${shown.length} מתוך ${rides.length} נסיעות` : ''} · נסיעות שהגיעו לפני העדכון יופיעו בלי החיפוש והסיבה
        </div>
      </div>
    </div>
  );
}

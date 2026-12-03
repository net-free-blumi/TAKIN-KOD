import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { X, RefreshCw, UserRound, Search, Clock, CarTaxiFront, Hand, CalendarDays, ScanLine, Send, Ban, Copy, Users, HardDrive, Cpu, Wifi, WifiOff, Plane, CreditCard, Smartphone, History, Settings2 } from 'lucide-react';
import { ApprovedUser } from '../types.ts';
import { fetchDriverProfile, DriverProfile } from '../services/api.ts';

// כרטיס נהג: בוחרים נהג ורואים עליו הכל במסך אחד מסודר.
// הנתונים מגיעים מ-/api/driver-profile (חיפושים, נסיעות, קבוצות, דיסק, חיבורים, מנוי, אפליקציה)
interface Props {
  isOpen: boolean;
  onClose: () => void;
  approvedUsers: ApprovedUser[];
  initialPhone?: string;
}

const PERIODS = [
  { days: 1, label: 'היום' },
  { days: 7, label: '7 ימים' },
  { days: 30, label: '30 ימים' },
];

const fmtMinutes = (m: number) => {
  if (!m) return '0 דק׳';
  if (m < 60) return `${m} דק׳`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} ש׳ ${r} דק׳` : `${h} ש׳`;
};
const fmtWhen = (v?: string | number | null) => {
  if (!v) return '—';
  const d = new Date(v);
  if (isNaN(d.getTime())) return String(v);
  return d.toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const WA_STATUS: Record<string, string> = {
  connected: 'מחובר',
  connecting: 'מתחבר...',
  disconnected: 'מנותק',
  logged_out: 'נותק מהטלפון - צריך לחבר מחדש',
  conflict: 'פתוח במקום אחר',
  pairing_ready: 'ממתין לקוד חיבור',
  qr_ready: 'ממתין לסריקת QR',
  none: 'לא חובר אף פעם',
};
const CLOSE_CODES: Record<string, string> = {
  '401': 'הוסר מהטלפון',
  '405': 'גרסה ישנה (מתעדכן לבד)',
  '408': 'פסק זמן ברשת',
  '428': 'החיבור נסגר',
  '440': 'נפתח במקום אחר',
  '500': 'ניתוק רגעי מוואטסאפ, חזר לבד',
  '503': 'ניתוק רגעי מוואטסאפ, חזר לבד',
  '515': 'השלמת חיבור (רגיל)',
};
const STORAGE_LABELS: Record<string, string> = {
  'lid-mapping': 'מיפוי אנשי קשר',
  'pre-key': 'מפתחות מוכנים',
  'sender-key': 'מפתחות קבוצות',
  session: 'שיחות מוצפנות',
  identity: 'זהויות',
  'app-state': 'סנכרון',
  other: 'אחר',
};

function Card({ title, icon, children, className = '' }: { title: string; icon: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl bg-[#0f1621] border border-[#1e2b3c] p-4 ${className}`}>
      <h3 className="text-sm font-bold text-white flex items-center gap-2 mb-3">
        <span className="text-amber-400">{icon}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function Kpi({ label, value, sub, icon, tone = 'text-white' }: { label: string; value: React.ReactNode; sub?: string; icon: React.ReactNode; tone?: string }) {
  return (
    <div className="rounded-xl bg-[#0b111a] border border-[#1b2737] p-3">
      <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
        <span>{label}</span>
        <span className="text-slate-500">{icon}</span>
      </div>
      <div className={`text-xl font-extrabold font-mono ${tone}`}>{value}</div>
      {sub && <div className="text-[10px] text-slate-500 mt-0.5">{sub}</div>}
    </div>
  );
}

// עמודות פשוטות: ערך לכל עמודה, תווית מתחת, מספר מעל
function Bars({ data, color, unit = '' }: { data: { label: string; value: number; hint?: string }[]; color: string; unit?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="flex items-end gap-1 h-36 pt-4" dir="ltr">
      {data.map((d, i) => (
        <div key={i} className="flex-1 min-w-0 flex flex-col items-center justify-end h-full group" title={`${d.hint || d.label}: ${d.value}${unit}`}>
          <span className="text-[9px] font-mono text-slate-400 mb-0.5 opacity-0 group-hover:opacity-100 sm:opacity-100">{d.value || ''}</span>
          <div className={`w-full rounded-t ${color} transition-all`} style={{ height: `${d.value ? Math.max(4, (d.value / max) * 100) : 0}%` }} />
          <span className="text-[9px] text-slate-500 mt-1 truncate w-full text-center">{d.label}</span>
        </div>
      ))}
    </div>
  );
}

export function DriverProfileModal({ isOpen, onClose, approvedUsers, initialPhone }: Props) {
  const [phone, setPhone] = useState(initialPhone || '');
  const [days, setDays] = useState(7);
  const [data, setData] = useState<DriverProfile | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [chart, setChart] = useState<'rides' | 'minutes'>('rides');

  useEffect(() => {
    if (isOpen && !phone) setPhone(initialPhone || approvedUsers[0]?.phone || '');
  }, [isOpen, initialPhone, approvedUsers, phone]);

  const load = useCallback(async () => {
    if (!phone) return;
    setLoading(true);
    setError('');
    try {
      setData(await fetchDriverProfile(phone, days));
    } catch (err: any) {
      setError(err?.message || 'הטעינה נכשלה');
    } finally {
      setLoading(false);
    }
  }, [phone, days]);

  useEffect(() => {
    if (isOpen) load();
  }, [isOpen, load]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // רשימת הקבוצות בוואטסאפ נטענת ברקע בפעם הראשונה - מרעננים פעם אחת כשהיא מוכנה
  useEffect(() => {
    if (!isOpen || !data?.groups || !('loading' in data.groups)) return;
    const t = setTimeout(load, 6000);
    return () => clearTimeout(t);
  }, [isOpen, data, load]);

  const drivers = useMemo(() => {
    const q = filter.trim();
    return approvedUsers.filter((u) => !q || u.name?.includes(q) || u.phone.includes(q));
  }, [approvedUsers, filter]);

  if (!isOpen) return null;

  const s = data?.stats;
  const wa = data?.whatsapp;
  const perDay = data?.perDay || [];
  const groups = data?.groups && !('loading' in data.groups) ? data.groups : null;
  const storageTotal = data?.storage?.files || 0;

  return (
    <div className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" dir="rtl" onClick={onClose}>
      <div className="w-full max-w-7xl h-[94vh] bg-[#0a0f16] border border-[#22324a] rounded-2xl shadow-2xl flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {/* כותרת */}
        <header className="px-4 sm:px-5 py-3 border-b border-[#1c2a3d] bg-[#0e1522] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300">
              <UserRound className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">כרטיס נהג</h2>
              <p className="text-[11px] text-slate-400">כל המידע על נהג אחד: חיפושים, נסיעות, קבוצות, חיבור, דיסק ומנוי</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg bg-[#121a26] border border-[#233348] p-0.5">
              {PERIODS.map((p) => (
                <button
                  key={p.days}
                  onClick={() => setDays(p.days)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${days === p.days ? 'bg-amber-500 text-black' : 'text-slate-300 hover:text-white'}`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <button onClick={load} className="p-2 rounded-lg bg-[#121a26] border border-[#233348] text-slate-300 hover:text-white cursor-pointer" title="רענון">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button onClick={onClose} className="p-2 rounded-lg bg-[#121a26] border border-[#233348] text-slate-300 hover:text-white cursor-pointer" aria-label="סגור">
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        <div className="flex flex-1 min-h-0">
          {/* רשימת הנהגים */}
          <aside className="w-60 shrink-0 border-l border-[#1c2a3d] bg-[#0c121b] flex-col hidden md:flex">
            <div className="p-2 border-b border-[#1c2a3d]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="חיפוש נהג..."
                  className="w-full bg-[#111a26] border border-[#233348] rounded-lg pr-8 pl-2 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-amber-500/50"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
              {drivers.map((u) => {
                const on = u.connectionStatus === 'connected';
                const sel = u.phone === phone;
                return (
                  <button
                    key={u.phone}
                    onClick={() => setPhone(u.phone)}
                    className={`w-full text-right px-2.5 py-2 rounded-lg cursor-pointer border transition-colors ${sel ? 'bg-amber-500/15 border-amber-500/40' : 'border-transparent hover:bg-[#141e2c]'}`}
                  >
                    <div className="flex items-center gap-2">
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${on ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]' : 'bg-rose-500/80'}`} title={on ? 'וואטסאפ מחובר' : 'וואטסאפ לא מחובר'} />
                      <span className={`text-xs font-semibold truncate ${sel ? 'text-amber-200' : 'text-slate-200'}`}>{u.name || 'נהג'}</span>
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 mr-4.5 pr-4">{u.phone}</div>
                  </button>
                );
              })}
            </div>
          </aside>

          <main className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4">
            {/* בחירת נהג במסך צר */}
            <select
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="md:hidden w-full bg-[#111a26] border border-[#233348] rounded-lg px-3 py-2 text-sm text-slate-200"
            >
              {approvedUsers.map((u) => (
                <option key={u.phone} value={u.phone}>
                  {u.connectionStatus === 'connected' ? '🟢' : '🔴'} {u.name || 'נהג'} ({u.phone})
                </option>
              ))}
            </select>

            {error && <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-rose-200 text-xs">{error}</div>}
            {!data && !error && <div className="text-center text-slate-400 text-sm py-20">{phone ? 'טוען...' : 'בחר נהג מהרשימה'}</div>}

            {data && (
              <>
                {/* זהות ומצב */}
                <section className="rounded-2xl bg-gradient-to-l from-[#131d2b] to-[#0f1621] border border-[#22324a] p-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-2xl">🚕</div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-lg font-black text-white">{data.driver.name}</h3>
                        {data.driver.isAdmin && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/20 text-violet-300 border border-violet-500/30">מנהל</span>}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-slate-400">
                        <span className="font-mono">{data.driver.phone}</span>
                        <button onClick={() => navigator.clipboard.writeText(data.driver.phone)} className="text-slate-500 hover:text-white cursor-pointer" title="העתק מספר">
                          <Copy className="w-3 h-3" />
                        </button>
                        {data.driver.addedAt && <span>· הצטרף {fmtWhen(data.driver.addedAt)}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs">
                    <span className={`px-2.5 py-1 rounded-full border flex items-center gap-1.5 ${wa?.connected ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-rose-500/10 border-rose-500/40 text-rose-300'}`}>
                      {wa?.connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
                      וואטסאפ: {WA_STATUS[wa?.status || 'none'] || wa?.status}
                    </span>
                    <span className={`px-2.5 py-1 rounded-full border ${data.search.active ? 'bg-amber-500/15 border-amber-500/40 text-amber-200' : 'bg-slate-800 border-slate-700 text-slate-300'}`}>
                      {data.search.active ? `🔎 מחפש: ${data.search.list.join(' + ')}` : '⏸️ תפוס (לא מחפש)'}
                    </span>
                    {data.telegram && (
                      <span className={`px-2.5 py-1 rounded-full border flex items-center gap-1 ${data.telegram.connected ? 'bg-sky-500/15 border-sky-500/40 text-sky-300' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
                        <Plane className="w-3.5 h-3.5 -rotate-45" /> טלגרם {data.telegram.connected ? 'מחובר' : 'לא מחובר'}
                      </span>
                    )}
                    {data.billing && (
                      <span className="px-2.5 py-1 rounded-full border bg-[#141d29] border-[#2a3a50] text-slate-200 flex items-center gap-1">
                        <CreditCard className="w-3.5 h-3.5 text-emerald-400" /> {data.billing.label}
                        {data.billing.daysLeft ? ` · עוד ${data.billing.daysLeft} ימים` : ''}
                      </span>
                    )}
                    <span className="px-2.5 py-1 rounded-full border bg-[#141d29] border-[#2a3a50] text-slate-200 flex items-center gap-1">
                      <Smartphone className="w-3.5 h-3.5 text-amber-400" /> אפליקציה {s?.appVersion ? `${s.appVersion} · ${s.appLastActive}` : 'לא בשימוש'}
                    </span>
                  </div>
                </section>

                {/* מספרים */}
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
                  <Kpi label="חיפושים" value={s?.totalSearches ?? 0} sub={`ב-${days === 1 ? 'היום' : `${days} ימים`}`} icon={<Search className="w-3.5 h-3.5" />} />
                  <Kpi label="זמן חיפוש" value={fmtMinutes(s?.activeMinutes || 0)} sub={`ממוצע לחיפוש ${fmtMinutes(s?.avgSearchMinutes || 0)}`} icon={<Clock className="w-3.5 h-3.5" />} />
                  <Kpi label="נסיעות שהגיעו" value={s?.ridesReceived ?? 0} tone="text-emerald-300" icon={<CarTaxiFront className="w-3.5 h-3.5" />} />
                  <Kpi label="ביקש (ת)" value={s?.claims ?? 0} tone="text-amber-300" icon={<Hand className="w-3.5 h-3.5" />} />
                  <Kpi label="ימי פעילות" value={s?.activeDays ?? 0} sub={`ממוצע ${fmtMinutes(s?.avgMinutesPerDay || 0)} ליום`} icon={<CalendarDays className="w-3.5 h-3.5" />} />
                  <Kpi label="נסרקו היום" value={data.today.scanned.toLocaleString('en')} sub="הודעות בקבוצות שלו" icon={<ScanLine className="w-3.5 h-3.5" />} />
                  <Kpi label="נשלחו היום" value={data.today.sent} tone="text-emerald-300" sub={`כפולות שנחסמו: ${data.today.duplicates}`} icon={<Send className="w-3.5 h-3.5" />} />
                  <Kpi label="לא תאמו היום" value={data.today.rejected.toLocaleString('en')} sub="נסיעות שלא התאימו לחיפוש" icon={<Ban className="w-3.5 h-3.5" />} />
                </div>

                {/* גרפים */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <Card title={`לפי ימים (${perDay.length} ימים אחרונים)`} icon={<CalendarDays className="w-4 h-4" />}>
                    <div className="flex gap-1.5 mb-1">
                      {(['rides', 'minutes'] as const).map((k) => (
                        <button key={k} onClick={() => setChart(k)} className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${chart === k ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-[#121a26] text-slate-400 border border-transparent'}`}>
                          {k === 'rides' ? 'נסיעות שהגיעו' : 'דקות חיפוש'}
                        </button>
                      ))}
                    </div>
                    <Bars
                      data={perDay.map((d) => ({ label: d.label, value: chart === 'rides' ? d.rides : d.minutes, hint: `${d.date} · ${d.searches} חיפושים` }))}
                      color={chart === 'rides' ? 'bg-emerald-500/80' : 'bg-sky-500/80'}
                      unit={chart === 'rides' ? ' נסיעות' : ' דקות'}
                    />
                  </Card>
                  <Card title="לפי שעות ביום (מתי הוא מחפש ומקבל נסיעות)" icon={<Clock className="w-4 h-4" />}>
                    <Bars
                      data={(data.hourly || []).map((h) => ({ label: h.hour.slice(0, 2), value: h.ridesCount, hint: `${h.hour} · ${h.searchesCount} חיפושים התחילו` }))}
                      color="bg-amber-500/80"
                      unit=" נסיעות"
                    />
                  </Card>
                </div>

                {/* משאבים */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <Card title="קבוצות וואטסאפ" icon={<Users className="w-4 h-4" />}>
                    {groups ? (
                      <>
                        <div className="flex items-baseline gap-3 mb-2">
                          <span className="text-3xl font-black text-white font-mono">{groups.count}</span>
                          <span className="text-xs text-slate-400">קבוצות · {groups.members.toLocaleString('en')} חברים בסך הכל</span>
                        </div>
                        <div className="text-[11px] text-slate-400 mb-1">הקבוצות הגדולות:</div>
                        <ul className="space-y-1">
                          {groups.biggest.map((g) => (
                            <li key={g.id} className="flex items-center justify-between text-xs">
                              <span className="text-slate-200 truncate">{g.name}</span>
                              <span className="font-mono text-slate-500 shrink-0 mr-2">{g.size}</span>
                            </li>
                          ))}
                        </ul>
                        {data.settings && (
                          <div className="mt-2 pt-2 border-t border-[#1e2b3c] text-[11px] text-slate-400">
                            כבויות באפליקציה: {data.settings.blockedGroups} · מועדפות: {data.settings.preferredGroups}
                          </div>
                        )}
                      </>
                    ) : (
                      <p className="text-xs text-slate-400">{data.groups && 'loading' in data.groups ? 'טוען את רשימת הקבוצות מוואטסאפ...' : 'הוואטסאפ של הנהג לא מחובר - אין גישה לקבוצות'}</p>
                    )}
                  </Card>

                  <Card title="מקום בשרת" icon={<HardDrive className="w-4 h-4" />}>
                    {data.storage ? (
                      <>
                        <div className="flex items-baseline gap-3 mb-1">
                          <span className="text-3xl font-black text-white font-mono">{data.storage.approxMB}</span>
                          <span className="text-xs text-slate-400">MB בדיסק · {storageTotal.toLocaleString('en')} קבצים</span>
                        </div>
                        <p className="text-[10px] text-slate-500 mb-2">מפתחות ההצפנה של וואטסאפ (אחד לכל איש קשר וחבר בקבוצה). גדל עם מספר הקבוצות.</p>
                        <div className="space-y-1">
                          {Object.entries(data.storage.byType).sort((a, b) => b[1] - a[1]).map(([k, n]) => (
                            <div key={k} className="text-[11px]">
                              <div className="flex justify-between text-slate-300">
                                <span>{STORAGE_LABELS[k] || k}</span>
                                <span className="font-mono text-slate-500">{n.toLocaleString('en')}</span>
                              </div>
                              <div className="h-1 rounded bg-[#1a2533] overflow-hidden">
                                <div className="h-full bg-indigo-400/70" style={{ width: `${storageTotal ? (n / storageTotal) * 100 : 0}%` }} />
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <p className="text-xs text-slate-400">אין נתונים</p>
                    )}
                  </Card>

                  <Card title="זיכרון והגדרות" icon={<Cpu className="w-4 h-4" />}>
                    {data.memory ? (
                      <div className="mb-3">
                        <div className="flex items-baseline gap-2">
                          <span className="text-3xl font-black text-white font-mono">~{data.memory.approxPerDriverMB}</span>
                          <span className="text-xs text-slate-400">MB זיכרון (הערכה)</span>
                        </div>
                        <p className="text-[10px] text-slate-500">כל החיבורים רצים בתהליך אחד ({data.memory.botTotalMB}MB ל-{data.memory.connectedSessions} נהגים מחוברים + הבוט הראשי), אז זה ממוצע לחיבור.</p>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400 mb-3">נתוני זיכרון יופיעו דקה אחרי עליית השרת</p>
                    )}
                    {data.settings && (
                      <ul className="text-xs text-slate-300 space-y-1">
                        <li className="flex items-center gap-1.5"><Settings2 className="w-3.5 h-3.5 text-slate-500" /> חלון כפילויות: {data.settings.dedupeMinutes} דקות</li>
                        {data.billing?.price ? <li>💳 מחיר מנוי: {data.billing.price}₪{data.billing.endText ? ` · עד ${data.billing.endText}` : ''}</li> : null}
                        {data.billing?.lastPayment ? <li>💰 תשלום אחרון: {fmtWhen((data.billing.lastPayment as any).at)}</li> : null}
                      </ul>
                    )}
                  </Card>
                </div>

                {/* היסטוריה */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <Card title="החיפושים האחרונים" icon={<Search className="w-4 h-4" />}>
                    {s?.recentSearches?.length ? (
                      <div className="max-h-72 overflow-y-auto divide-y divide-[#1b2737]">
                        {s.recentSearches.map((r) => (
                          <div key={r.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <div className="text-slate-100 font-semibold truncate">{r.query}</div>
                              <div className="text-[10px] text-slate-500">{r.startedAt} · {fmtMinutes(r.durationMinutes)}</div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-emerald-300 font-mono">{r.matchesCount} נסיעות</span>
                              {r.status === 'active' && <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px]">פעיל</span>}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400">אין חיפושים בתקופה הזו</p>
                    )}
                  </Card>

                  <Card title="הנסיעות האחרונות שהגיעו אליו" icon={<CarTaxiFront className="w-4 h-4" />}>
                    {data.recentRides?.length ? (
                      <div className="max-h-72 overflow-y-auto divide-y divide-[#1b2737]">
                        {data.recentRides.map((r) => (
                          <div key={r.id} className="py-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-100 truncate">{String(r.text || '').split('\n').slice(0, 2).join(' · ')}</span>
                              <span className="text-[10px] text-slate-500 shrink-0">{fmtWhen(r.at)}</span>
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {r.group}
                              {r.status === 'got' ? ' · ✅ קיבל' : r.status === 'requested' ? ' · ✋ ביקש' : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-400">עוד לא הגיעו נסיעות</p>
                    )}
                  </Card>
                </div>

                <Card title="היסטוריית חיבור לוואטסאפ (מאז עליית השרת)" icon={<History className="w-4 h-4" />}>
                  <div className="text-xs text-slate-300 mb-2">
                    מחובר מאז: <b>{fmtWhen(wa?.connectedAt)}</b>
                    {wa?.lastDisconnectReason ? <> · ניתוק אחרון: <b>{CLOSE_CODES[wa.lastDisconnectReason] || wa.lastDisconnectReason}</b></> : null}
                  </div>
                  {wa?.history?.length ? (
                    <div className="flex flex-wrap gap-1.5">
                      {wa.history.map((e, i) => (
                        <span key={i} className={`px-2 py-0.5 rounded-md text-[10px] border ${e.type === 'open' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>
                          {fmtWhen(e.at)} · {e.type === 'open' ? 'התחבר' : `נותק${e.code ? ` (${CLOSE_CODES[e.code] || e.code})` : ''}`}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">אין ניתוקים מאז שהשרת עלה</p>
                  )}
                </Card>
              </>
            )}
          </main>
        </div>
      </div>
    </div>
  );
}

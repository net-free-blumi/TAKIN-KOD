import React, { useEffect, useMemo, useState } from 'react';
import { X, Save, RotateCcw, ChevronUp, ChevronDown, Eye, EyeOff, Lock, Trash2, Undo2, Search, Smartphone, Zap, MousePointerClick, ListChecks } from 'lucide-react';
import { fetchBotTexts, saveBotTextsApi, BotTexts, BotScreen, BotCard, BotCommand } from '../services/api.ts';
import { askConfirm } from './ConfirmDialog';

// עורך הבוט - שליטה מלאה בכל מה שהנהג רואה ויכול לעשות בבוט:
// 📱 מסכים: עריכת כל שורה, כפתור ושורת תפריט, עם תצוגה חיה כמו בוואטסאפ
// ⚡ פקודות: כיבוי/הפעלה של כל פקודה (פקודה כבויה = הבוט עונה שהיא כבויה, והכפתורים שלה נעלמים)
// 🔘 כפתורים: כל הכפתורים של הבוט במקום אחד - שינוי שם או מחיקה מכל המסכים
// 📝 השינויים: כל מה ששונה, עם ביטול לכל שינוי בנפרד
interface Props {
  isOpen: boolean;
  onClose: () => void;
}

type Tab = 'screens' | 'commands' | 'buttons' | 'changes';
const EMPTY: BotTexts = { lines: {}, buttons: {}, rows: {}, order: {}, hidden: [], hiddenButtons: [], disabledCommands: [], disabledReply: '' };
const norm = (t: BotTexts): Required<BotTexts> => ({ ...EMPTY, ...t, hiddenButtons: t.hiddenButtons || [], disabledCommands: t.disabledCommands || [], disabledReply: t.disabledReply || '' }) as Required<BotTexts>;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const isDynamic = (s: string) => s.includes('⟪');
const shown = (s: string) => s.replace(/⟪([^⟫]*)⟫/g, '$1');

// עיצוב וואטסאפ: *מודגש* _נטוי_ ~קו~
function formatLine(line: string) {
  const parts = shown(line).split(/(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g);
  return parts.map((p, i) =>
    p.length > 2 && p.startsWith('*') && p.endsWith('*') ? <strong key={i}>{p.slice(1, -1)}</strong>
      : p.length > 2 && p.startsWith('_') && p.endsWith('_') ? <em key={i}>{p.slice(1, -1)}</em>
        : p.length > 2 && p.startsWith('~') && p.endsWith('~') ? <s key={i}>{p.slice(1, -1)}</s>
          : <React.Fragment key={i}>{p}</React.Fragment>);
}

export function BotEditorModal({ isOpen, onClose }: Props) {
  const [screens, setScreens] = useState<BotScreen[]>([]);
  const [commands, setCommands] = useState<BotCommand[]>([]);
  const [defaultReply, setDefaultReply] = useState('');
  const [saved, setSaved] = useState<Required<BotTexts>>(norm(EMPTY));
  const [draft, setDraft] = useState<Required<BotTexts>>(norm(EMPTY));
  const [tab, setTab] = useState<Tab>('screens');
  const [active, setActive] = useState('');
  const [screenFilter, setScreenFilter] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setMessage(null);
    fetchBotTexts()
      .then((r) => {
        setScreens(r.screens);
        setCommands(r.commands);
        setDefaultReply(r.defaultDisabledReply);
        setSaved(norm(r.texts));
        setDraft(norm(r.texts));
        setActive((a) => a || r.screens[0]?.id || '');
      })
      .catch((err) => setMessage({ ok: false, text: err?.message || 'הטעינה נכשלה' }));
  }, [isOpen]);

  // מילה שהנהג כותב / מזהה כפתור -> פקודה (כמו בשרת)
  const commandWords = useMemo(
    () => commands.flatMap((c) => c.words.map((w) => [w.trim().toLowerCase().replace(/\s+/g, ' '), c.key] as const)).sort((a, b) => b[0].length - a[0].length),
    [commands],
  );
  const commandOf = (id?: string) => {
    const t = String(id || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!t) return null;
    for (const [w, key] of commandWords) if (t === w || t.startsWith(w + ' ')) return key;
    return null;
  };
  const isOff = (id?: string) => {
    const key = commandOf(id);
    return Boolean(key && draft.disabledCommands.includes(key));
  };
  const commandTitle = (key: string | null) => commands.find((c) => c.key === key)?.title || '';

  // כל הכפתורים של הבוט (לפי השם המקורי) ובאילו מסכים הם מופיעים
  const allButtons = useMemo(() => {
    const map = new Map<string, { text: string; id?: string; screens: string[] }>();
    for (const s of screens) {
      for (const b of s.original?.buttons || []) {
        if (b.url || isDynamic(b.text)) continue;
        const e = map.get(b.text) || { text: b.text, id: b.id, screens: [] };
        if (!e.screens.includes(s.title)) e.screens.push(s.title);
        map.set(b.text, e);
      }
    }
    return [...map.values()].sort((a, b) => b.screens.length - a.screens.length);
  }, [screens]);

  const dirty = useMemo(() => JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);
  const screen = screens.find((s) => s.id === active);
  const groups = useMemo(() => {
    const q = screenFilter.trim();
    const map = new Map<string, BotScreen[]>();
    for (const s of screens) {
      if (q && !s.title.includes(q) && !s.group.includes(q) && !(s.original?.text || '').includes(q)) continue;
      map.set(s.group, [...(map.get(s.group) || []), s]);
    }
    return [...map.entries()];
  }, [screens, screenFilter]);

  if (!isOpen) return null;

  const update = (fn: (d: Required<BotTexts>) => void) =>
    setDraft((d) => {
      const n = clone(d);
      fn(n);
      return n;
    });

  const close = async () => {
    if (dirty && !(await askConfirm('לסגור בלי לשמור את השינויים?', { danger: true, yes: 'כן, לסגור' }))) return;
    onClose();
  };

  const save = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await saveBotTextsApi(draft);
      setSaved(norm(r.texts));
      setDraft(norm(r.texts));
      setScreens(r.screens);
      setMessage({ ok: true, text: '✅ נשמר. מעכשיו כל הנהגים רואים את הבוט כך' });
    } catch (err: any) {
      setMessage({ ok: false, text: err?.message || 'השמירה נכשלה' });
    } finally {
      setBusy(false);
    }
  };

  // ---------- התצוגה החיה: הכרטיס כפי שהנהג יראה אותו עם הטיוטה ----------
  const applyDraft = (card: BotCard): BotCard => {
    const text = card.text
      .split('\n')
      .flatMap((l) => (Object.prototype.hasOwnProperty.call(draft.lines, l) ? (draft.lines[l] === '' ? [] : [draft.lines[l]]) : [l]))
      .join('\n');
    const buttons = (card.buttons || [])
      .filter((b) => !draft.hiddenButtons.includes(b.text) && !(!b.url && isOff((b as any).say || b.id)))
      .map((b) => ({ ...b, text: draft.buttons[b.text] || b.text }));
    let menu = card.menu;
    if (menu) {
      menu = {
        label: draft.buttons[menu.label] || menu.label,
        sections: menu.sections
          .map((sec) => {
            const order = draft.order[sec.title] || [];
            const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length + 1);
            const rows = sec.rows
              .filter((r) => !draft.hidden.includes(r.id) && !isOff(r.id))
              .map((r, i) => ({ r: { ...r, ...(draft.rows[r.id] || {}) }, i }))
              .sort((a, b) => rank(a.r.id) - rank(b.r.id) || a.i - b.i)
              .map((x) => x.r);
            return { ...sec, rows };
          })
          .filter((sec) => sec.rows.length),
      };
      if (!menu.sections.length) menu = undefined;
    }
    return { text, buttons, menu };
  };

  const Preview = ({ card }: { card: BotCard }) => {
    const c = applyDraft(card);
    return (
      <div className="rounded-3xl border-[6px] border-[#1f2937] bg-[#e5ddd5] p-3 min-h-[420px] shadow-2xl" style={{ backgroundImage: 'radial-gradient(rgba(0,0,0,0.04) 1px, transparent 1px)', backgroundSize: '14px 14px' }}>
        <div className="text-center text-[10px] text-slate-600 bg-white/70 rounded-full px-3 py-0.5 w-fit mx-auto mb-2">כך הנהג רואה</div>
        <div className="max-w-[300px] mr-0 ml-auto">
          <div className="rounded-xl rounded-tr-none bg-white shadow px-3 py-2 text-[13px] text-slate-900 leading-relaxed whitespace-pre-wrap" dir="rtl">
            {c.text.split('\n').map((l, i) => <div key={i} className="min-h-[1.1em]">{formatLine(l)}</div>)}
            <div className="text-[10px] text-slate-400 text-left mt-1">12:00</div>
          </div>
          {c.buttons?.map((b, i) => (
            <div key={i} className="mt-1 rounded-lg bg-white shadow py-2 text-[13px] font-semibold text-center text-sky-600">
              {b.url ? '🔗 ' : ''}{shown(b.text)}
            </div>
          ))}
          {c.menu && (
            <div className="mt-1 rounded-lg bg-white shadow overflow-hidden">
              <div className="py-2 text-center text-sky-600 text-[13px] font-semibold border-b border-slate-100">☰ {c.menu.label}</div>
              {c.menu.sections.map((sec) => (
                <div key={sec.title} className="px-2.5 py-1">
                  <div className="text-[10px] font-bold text-emerald-700">{sec.title}</div>
                  {sec.rows.map((r) => (
                    <div key={r.id} className="py-1 border-b border-slate-100 last:border-0">
                      <div className="text-[12px] text-slate-900">{r.title}</div>
                      {r.description && <div className="text-[10px] text-slate-500">{r.description}</div>}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  // ---------- טאב מסכים: טופס עריכה מסודר ----------
  const ScreenEditor = ({ card }: { card: BotCard }) => {
    const lines = card.text.split('\n');
    return (
      <div className="space-y-4">
        <section className="rounded-xl bg-[#101826] border border-[#22324a] p-3">
          <h4 className="text-xs font-bold text-slate-200 mb-2">📝 טקסט ההודעה <span className="font-normal text-slate-500">· *מודגש* _נטוי_ · שורה ריקה = מחיקת השורה</span></h4>
          <div className="space-y-1.5">
            {lines.map((orig, i) => {
              if (!orig.trim()) return <div key={i} className="h-1" />;
              const has = Object.prototype.hasOwnProperty.call(draft.lines, orig);
              const value = has ? draft.lines[orig] : orig;
              if (isDynamic(orig)) {
                return (
                  <div key={i} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0b111a] border border-[#1b2737] text-xs text-slate-400" title="שורה עם נתונים של הנהג (שם, קוד, חיפוש) - לא נערכת">
                    <Lock className="w-3.5 h-3.5 shrink-0 text-slate-500" />
                    <span className="truncate">{shown(orig)}</span>
                  </div>
                );
              }
              const deleted = has && value === '';
              return (
                <div key={i} className="flex items-center gap-1.5">
                  <input
                    value={deleted ? '' : value}
                    placeholder={deleted ? `🗑️ נמחק: ${orig}` : ''}
                    onChange={(e) => update((d) => { if (e.target.value === orig) delete d.lines[orig]; else d.lines[orig] = e.target.value; })}
                    className={`flex-1 min-w-0 rounded-lg px-2.5 py-1.5 text-xs border focus:outline-none focus:border-emerald-500 ${deleted ? 'bg-rose-950/30 border-rose-500/40 placeholder-rose-300/70' : has ? 'bg-amber-950/30 border-amber-500/40 text-amber-100' : 'bg-[#0b111a] border-[#1b2737] text-slate-200'}`}
                  />
                  {has ? (
                    <button onClick={() => update((d) => { delete d.lines[orig]; })} className="p-1.5 rounded-md text-amber-300 hover:bg-amber-500/10 cursor-pointer" title="החזר לטקסט המקורי"><Undo2 className="w-3.5 h-3.5" /></button>
                  ) : (
                    <button onClick={() => update((d) => { d.lines[orig] = ''; })} className="p-1.5 rounded-md text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer" title="מחק את השורה"><Trash2 className="w-3.5 h-3.5" /></button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {card.buttons?.length ? (
          <section className="rounded-xl bg-[#101826] border border-[#22324a] p-3">
            <h4 className="text-xs font-bold text-slate-200 mb-2">🔘 כפתורים <span className="font-normal text-slate-500">· שינוי שם או מחיקה חלים על הכפתור בכל המסכים</span></h4>
            <div className="space-y-1.5">
              {card.buttons.map((b, i) => {
                if (b.url) return <div key={i} className="text-xs text-slate-500 px-2">🔗 {shown(b.text)} (קישור קבוע)</div>;
                const cmd = commandOf((b as any).say || b.id);
                const off = isOff((b as any).say || b.id);
                const removed = draft.hiddenButtons.includes(b.text);
                return (
                  <div key={i} className={`flex items-center gap-1.5 ${removed || off ? 'opacity-60' : ''}`}>
                    <input
                      value={draft.buttons[b.text] || b.text}
                      maxLength={24}
                      disabled={removed || off}
                      onChange={(e) => update((d) => { const v = e.target.value; if (!v.trim() || v === b.text) delete d.buttons[b.text]; else d.buttons[b.text] = v; })}
                      className={`flex-1 min-w-0 rounded-lg px-2.5 py-1.5 text-xs border bg-[#0b111a] focus:outline-none focus:border-emerald-500 ${draft.buttons[b.text] ? 'border-amber-500/40 text-amber-100' : 'border-[#1b2737] text-slate-200'} ${removed ? 'line-through' : ''}`}
                    />
                    {off ? (
                      <span className="text-[10px] px-2 py-1 rounded bg-rose-500/10 text-rose-300 border border-rose-500/30 whitespace-nowrap">הפקודה כבויה</span>
                    ) : (
                      <button
                        onClick={() => update((d) => { d.hiddenButtons = removed ? d.hiddenButtons.filter((x) => x !== b.text) : [...d.hiddenButtons, b.text]; })}
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${removed ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-rose-500/10 text-rose-300 border border-rose-500/30 hover:bg-rose-500/20'}`}
                      >
                        {removed ? '↩️ החזר' : '🗑️ מחק'}
                      </button>
                    )}
                    {cmd && <span className="hidden lg:inline text-[10px] text-slate-500 whitespace-nowrap">{commandTitle(cmd)}</span>}
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {card.menu && (
          <section className="rounded-xl bg-[#101826] border border-[#22324a] p-3">
            <h4 className="text-xs font-bold text-slate-200 mb-2">☰ התפריט הנפתח <span className="font-normal text-slate-500">· אותו תפריט בכל המסכים · חצים = סדר · עין = הסתרה</span></h4>
            {card.menu.sections.map((sec) => {
              const order = draft.order[sec.title] || [];
              const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length + 1);
              const rows = sec.rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r.id) - rank(b.r.id) || a.i - b.i).map((x) => x.r);
              const ids = rows.map((r) => r.id);
              const move = (id: string, dir: -1 | 1) => update((d) => {
                const o = [...ids];
                const i = o.indexOf(id);
                const j = i + dir;
                if (j < 0 || j >= o.length) return;
                [o[i], o[j]] = [o[j], o[i]];
                d.order[sec.title] = o;
              });
              return (
                <div key={sec.title} className="mb-2">
                  <div className="text-[11px] font-bold text-emerald-400 mb-1">{sec.title}</div>
                  {rows.map((r, idx) => {
                    const hidden = draft.hidden.includes(r.id);
                    const off = isOff(r.id);
                    const e = draft.rows[r.id] || {};
                    const setRow = (field: 'title' | 'description', v: string) => update((d) => {
                      const row = { ...(d.rows[r.id] || {}) };
                      const orig = field === 'title' ? r.title : r.description || '';
                      if (v === orig || (field === 'title' && !v.trim())) delete row[field]; else row[field] = v;
                      if (Object.keys(row).length) d.rows[r.id] = row; else delete d.rows[r.id];
                    });
                    return (
                      <div key={r.id} className={`flex items-center gap-1.5 py-1 ${hidden || off ? 'opacity-50' : ''}`}>
                        <div className="flex flex-col">
                          <button disabled={idx === 0} onClick={() => move(r.id, -1)} className="text-slate-500 hover:text-white disabled:opacity-20 cursor-pointer" aria-label="למעלה"><ChevronUp className="w-3.5 h-3.5" /></button>
                          <button disabled={idx === rows.length - 1} onClick={() => move(r.id, 1)} className="text-slate-500 hover:text-white disabled:opacity-20 cursor-pointer" aria-label="למטה"><ChevronDown className="w-3.5 h-3.5" /></button>
                        </div>
                        <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-1">
                          <input value={e.title ?? r.title} maxLength={24} onChange={(ev) => setRow('title', ev.target.value)} className={`rounded-md px-2 py-1 text-xs border bg-[#0b111a] focus:outline-none focus:border-emerald-500 ${e.title ? 'border-amber-500/40 text-amber-100' : 'border-[#1b2737] text-slate-200'}`} />
                          <input value={e.description ?? r.description ?? ''} maxLength={72} placeholder="תיאור" onChange={(ev) => setRow('description', ev.target.value)} className={`rounded-md px-2 py-1 text-[11px] border bg-[#0b111a] focus:outline-none focus:border-emerald-500 ${e.description !== undefined ? 'border-amber-500/40 text-amber-100' : 'border-[#1b2737] text-slate-400'}`} />
                        </div>
                        {off ? (
                          <span className="text-[10px] px-1.5 py-1 rounded bg-rose-500/10 text-rose-300 border border-rose-500/30 whitespace-nowrap">כבויה</span>
                        ) : (
                          <button onClick={() => update((d) => { d.hidden = hidden ? d.hidden.filter((x) => x !== r.id) : [...d.hidden, r.id]; })} className={`p-1.5 rounded-md cursor-pointer ${hidden ? 'text-rose-300 bg-rose-500/10' : 'text-slate-400 hover:text-white'}`} title={hidden ? 'מוסתר - לחץ להצגה' : 'הסתר מהתפריט'}>
                            {hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </section>
        )}
      </div>
    );
  };

  // ---------- רשימת השינויים ----------
  const changes: { label: string; undo: () => void }[] = [];
  for (const [from, to] of Object.entries(draft.lines)) changes.push({ label: to === '' ? `🗑️ שורה נמחקה: "${from}"` : `✏️ שורה: "${from}" ← "${to}"`, undo: () => update((d) => { delete d.lines[from]; }) });
  for (const [from, to] of Object.entries(draft.buttons)) changes.push({ label: `🔘 כפתור: "${from}" ← "${to}"`, undo: () => update((d) => { delete d.buttons[from]; }) });
  for (const t of draft.hiddenButtons) changes.push({ label: `🗑️ כפתור נמחק: "${t}"`, undo: () => update((d) => { d.hiddenButtons = d.hiddenButtons.filter((x) => x !== t); }) });
  for (const k of draft.disabledCommands) changes.push({ label: `⛔ פקודה כבויה: ${commandTitle(k) || k}`, undo: () => update((d) => { d.disabledCommands = d.disabledCommands.filter((x) => x !== k); }) });
  for (const [id, r] of Object.entries(draft.rows)) changes.push({ label: `☰ שורת תפריט "${id}": ${[r.title && `שם "${r.title}"`, r.description !== undefined && `תיאור "${r.description}"`].filter(Boolean).join(', ')}`, undo: () => update((d) => { delete d.rows[id]; }) });
  for (const id of draft.hidden) changes.push({ label: `👁️ הוסתר מהתפריט: "${id}"`, undo: () => update((d) => { d.hidden = d.hidden.filter((x) => x !== id); }) });
  for (const title of Object.keys(draft.order)) changes.push({ label: `↕️ סדר חדש בתפריט: ${title}`, undo: () => update((d) => { delete d.order[title]; }) });
  if (draft.disabledReply) changes.push({ label: '💬 תשובה מותאמת לפקודה כבויה', undo: () => update((d) => { d.disabledReply = ''; }) });

  const TABS: { id: Tab; label: string; icon: React.ReactNode; count?: number }[] = [
    { id: 'screens', label: 'מסכים', icon: <Smartphone className="w-4 h-4" /> },
    { id: 'commands', label: 'פקודות', icon: <Zap className="w-4 h-4" />, count: draft.disabledCommands.length },
    { id: 'buttons', label: 'כל הכפתורים', icon: <MousePointerClick className="w-4 h-4" />, count: draft.hiddenButtons.length },
    { id: 'changes', label: 'השינויים שלי', icon: <ListChecks className="w-4 h-4" />, count: changes.length },
  ];
  const commandGroups = [...new Set(commands.map((c) => c.group))];

  return (
    <div className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" dir="rtl" onClick={close}>
      <div className="bg-[#0a0f16] border border-[#23354d] w-full max-w-7xl rounded-2xl shadow-2xl flex flex-col h-[94vh] overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {/* כותרת */}
        <header className="px-4 py-3 border-b border-[#1c2a3d] bg-[#0e1522] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white">🤖 עורך הבוט</h2>
            <p className="text-[11px] text-slate-400">שליטה מלאה בכל מה שהנהג רואה ויכול לעשות. שום דבר לא משתנה אצל הנהגים עד שלוחצים <b className="text-emerald-300">שמור</b>.</p>
          </div>
          <div className="flex items-center gap-2">
            {dirty && <span className="text-[11px] text-amber-300 font-semibold">● יש שינויים שלא נשמרו</span>}
            {dirty && (
              <button onClick={() => setDraft(clone(saved))} className="px-3 py-2 rounded-lg bg-[#182333] hover:bg-[#202f45] border border-slate-700/50 text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer">
                <RotateCcw className="w-3.5 h-3.5" /> בטל שינויים
              </button>
            )}
            <button onClick={save} disabled={!dirty || busy} className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${dirty && !busy ? 'bg-emerald-500 hover:bg-emerald-400 text-black cursor-pointer' : 'bg-slate-800 text-slate-500 cursor-not-allowed'}`}>
              <Save className="w-3.5 h-3.5" /> {busy ? 'שומר...' : 'שמור'}
            </button>
            <button onClick={close} className="w-8 h-8 rounded-lg bg-[#182333] hover:bg-[#202f45] border border-slate-700/50 flex items-center justify-center text-slate-300 cursor-pointer" aria-label="סגור">
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* לשוניות */}
        <nav className="px-3 pt-2 border-b border-[#1c2a3d] bg-[#0c121b] flex gap-1 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-t-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap border-b-2 ${tab === t.id ? 'text-amber-200 border-amber-400 bg-[#121b28]' : 'text-slate-400 border-transparent hover:text-slate-200'}`}
            >
              {t.icon} {t.label}
              {t.count ? <span className="px-1.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px]">{t.count}</span> : null}
            </button>
          ))}
        </nav>
        {message && <div className={`px-4 py-2 text-xs border-b border-[#1c2a3d] ${message.ok ? 'text-emerald-300' : 'text-rose-300'}`}>{message.text}</div>}

        <div className="flex-1 min-h-0 flex">
          {tab === 'screens' && (
            <>
              <aside className="w-56 shrink-0 border-l border-[#1c2a3d] bg-[#0c121b] flex flex-col">
                <div className="p-2 border-b border-[#1c2a3d] relative">
                  <Search className="w-3.5 h-3.5 absolute right-4 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input value={screenFilter} onChange={(e) => setScreenFilter(e.target.value)} placeholder="חיפוש מסך או טקסט..." className="w-full bg-[#111a26] border border-[#233348] rounded-lg pr-7 pl-2 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none" />
                </div>
                <div className="flex-1 overflow-y-auto p-2 space-y-3">
                  {groups.map(([group, list]) => (
                    <div key={group}>
                      <div className="text-[10px] font-bold text-slate-500 px-2 mb-1">{group}</div>
                      {list.map((s) => (
                        <button key={s.id} onClick={() => setActive(s.id)} className={`block w-full text-right px-2 py-1.5 rounded-lg text-xs cursor-pointer ${s.id === active ? 'bg-amber-500/15 text-amber-200' : 'text-slate-300 hover:bg-[#162130]'}`}>
                          {s.title}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </aside>
              <div className="flex-1 min-w-0 overflow-y-auto p-4">
                {!screen ? (
                  <p className="text-slate-400 text-sm">{screens.length ? 'בחר מסך מהרשימה' : 'טוען...'}</p>
                ) : screen.error || !screen.original ? (
                  <p className="text-rose-300 text-sm">לא ניתן להציג את המסך: {screen.error}</p>
                ) : (
                  <div className="grid grid-cols-1 xl:grid-cols-[1fr_340px] gap-5 items-start">
                    <div>
                      <div className="text-xs text-slate-400 mb-2">{screen.group} · <b className="text-slate-200">{screen.title}</b></div>
                      {ScreenEditor({ card: screen.original })}
                    </div>
                    <div className="xl:sticky xl:top-0">
                      {Preview({ card: screen.original })}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {tab === 'commands' && (
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div className="rounded-xl bg-[#101826] border border-[#22324a] p-3 text-xs text-slate-300 leading-relaxed">
                ⚡ <b>פקודה כבויה</b>: כשנהג כותב אותה או לוחץ על הכפתור שלה, הבוט עונה בהודעה הקצרה שלמטה במקום לבצע. הכפתורים והשורות שלה <b>נעלמים מכל המסכים</b>. אתה (המנהל) תמיד יכול להשתמש בכל הפקודות.
                <div className="mt-2">
                  <label className="text-[11px] text-slate-400">התשובה לנהג כשהפקודה כבויה:</label>
                  <textarea
                    value={draft.disabledReply || ''}
                    placeholder={defaultReply}
                    rows={2}
                    maxLength={300}
                    onChange={(e) => update((d) => { d.disabledReply = e.target.value; })}
                    className="w-full mt-1 rounded-lg px-2.5 py-1.5 text-xs bg-[#0b111a] border border-[#1b2737] text-slate-200 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
              {commandGroups.map((g) => (
                <section key={g}>
                  <h4 className="text-xs font-bold text-amber-300 mb-1.5">{g}</h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {commands.filter((c) => c.group === g).map((c) => {
                      const off = draft.disabledCommands.includes(c.key);
                      return (
                        <div key={c.key} className={`rounded-xl border p-3 flex items-start justify-between gap-3 ${off ? 'bg-rose-950/20 border-rose-500/30' : 'bg-[#0f1621] border-[#1e2b3c]'}`}>
                          <div className="min-w-0">
                            <div className={`text-sm font-semibold ${off ? 'text-rose-200 line-through' : 'text-white'}`}>{c.title}</div>
                            <div className="text-[11px] text-slate-400">{c.description}</div>
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {c.words.slice(0, 6).map((w) => (
                                <span key={w} className="px-1.5 py-0.5 rounded bg-[#162130] text-[10px] text-slate-300 font-mono">{w}</span>
                              ))}
                            </div>
                          </div>
                          {c.locked ? (
                            <span className="shrink-0 flex items-center gap-1 text-[10px] text-slate-400 px-2 py-1 rounded bg-slate-800" title="בלי התפריט הנהג נתקע - תמיד פעיל"><Lock className="w-3 h-3" /> תמיד פעיל</span>
                          ) : (
                            <button
                              role="switch"
                              aria-checked={!off}
                              onClick={() => update((d) => { d.disabledCommands = off ? d.disabledCommands.filter((x) => x !== c.key) : [...d.disabledCommands, c.key]; })}
                              className={`shrink-0 relative w-12 h-6 rounded-full transition-colors cursor-pointer ${off ? 'bg-slate-700' : 'bg-emerald-500'}`}
                              title={off ? 'כבויה - לחץ להפעלה' : 'פעילה - לחץ לכיבוי'}
                            >
                              <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${off ? 'right-0.5' : 'right-[26px]'}`} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}

          {tab === 'buttons' && (
            <div className="flex-1 overflow-y-auto p-4">
              <p className="text-xs text-slate-400 mb-3">כל הכפתורים של הבוט. שינוי שם או מחיקה חלים על הכפתור <b>בכל המסכים</b> שבהם הוא מופיע.</p>
              <div className="space-y-1.5">
                {allButtons.map((b) => {
                  const removed = draft.hiddenButtons.includes(b.text);
                  const off = isOff(b.id);
                  return (
                    <div key={b.text} className={`rounded-xl border p-2.5 flex flex-wrap items-center gap-2 ${removed || off ? 'bg-rose-950/15 border-rose-500/25' : 'bg-[#0f1621] border-[#1e2b3c]'}`}>
                      <input
                        value={draft.buttons[b.text] || b.text}
                        maxLength={24}
                        disabled={removed || off}
                        onChange={(e) => update((d) => { const v = e.target.value; if (!v.trim() || v === b.text) delete d.buttons[b.text]; else d.buttons[b.text] = v; })}
                        className={`w-48 rounded-lg px-2.5 py-1.5 text-xs border bg-[#0b111a] focus:outline-none focus:border-emerald-500 ${draft.buttons[b.text] ? 'border-amber-500/40 text-amber-100' : 'border-[#1b2737] text-slate-200'} ${removed ? 'line-through opacity-60' : ''}`}
                      />
                      <span className="flex-1 min-w-[120px] text-[11px] text-slate-500 truncate" title={b.screens.join(' · ')}>
                        מופיע ב-{b.screens.length} מסכים: {b.screens.slice(0, 3).join(' · ')}{b.screens.length > 3 ? '...' : ''}
                      </span>
                      {off ? (
                        <span className="text-[10px] px-2 py-1 rounded bg-rose-500/10 text-rose-300 border border-rose-500/30">הפקודה שלו כבויה</span>
                      ) : (
                        <button
                          onClick={() => update((d) => { d.hiddenButtons = removed ? d.hiddenButtons.filter((x) => x !== b.text) : [...d.hiddenButtons, b.text]; })}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${removed ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30' : 'bg-rose-500/10 text-rose-300 border border-rose-500/30 hover:bg-rose-500/20'}`}
                        >
                          {removed ? '↩️ החזר' : '🗑️ מחק מכל המסכים'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'changes' && (
            <div className="flex-1 overflow-y-auto p-4">
              {changes.length ? (
                <>
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-xs text-slate-400">{changes.length} שינויים לעומת הבוט המקורי</p>
                    <button onClick={async () => (await askConfirm('להחזיר את כל הבוט למקור?', { danger: true })) && setDraft(norm(EMPTY))} className="px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs cursor-pointer">
                      החזר הכל למקור
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {changes.map((c, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 rounded-lg bg-[#0f1621] border border-[#1e2b3c] px-3 py-2 text-xs text-slate-200">
                        <span className="min-w-0 break-words">{c.label}</span>
                        <button onClick={c.undo} className="shrink-0 px-2 py-1 rounded-md text-amber-300 hover:bg-amber-500/10 cursor-pointer flex items-center gap-1"><Undo2 className="w-3.5 h-3.5" /> בטל</button>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <p className="text-sm text-slate-400 text-center py-16">הבוט כמו במקור - אין שינויים</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

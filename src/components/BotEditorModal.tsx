import React, { useEffect, useMemo, useState } from 'react';
import { X, Save, RotateCcw, ChevronUp, ChevronDown, Eye, EyeOff, Lock, Pencil } from 'lucide-react';
import { fetchBotTexts, saveBotTextsApi, BotTexts, BotScreen, BotCard } from '../services/api.ts';

// עורך הבוט: הדמיה של כל מסך כמו בוואטסאפ, ועריכה בלחיצה של שורות, כפתורים ושורות תפריט (שם, תיאור, סדר, הסתרה).
// השמירה חלה מיד על כל הנהגים. שורה עם ⟪...⟫ תלויה בנהג (שם, קוד) ולכן נעולה
interface Props {
  isOpen: boolean;
  onClose: () => void;
}

const EMPTY: BotTexts = { lines: {}, buttons: {}, rows: {}, order: {}, hidden: [] };
const isDynamic = (s: string) => s.includes('⟪');
const shown = (s: string) => s.replace(/⟪([^⟫]*)⟫/g, '$1');

// עיצוב וואטסאפ בסיסי: *מודגש* ו-_נטוי_
function formatLine(line: string) {
  const parts = shown(line).split(/(\*[^*\n]+\*|_[^_\n]+_)/g);
  return parts.map((p, i) =>
    p.startsWith('*') && p.endsWith('*') && p.length > 2 ? <strong key={i}>{p.slice(1, -1)}</strong>
      : p.startsWith('_') && p.endsWith('_') && p.length > 2 ? <em key={i}>{p.slice(1, -1)}</em>
        : <React.Fragment key={i}>{p}</React.Fragment>);
}

export function BotEditorModal({ isOpen, onClose }: Props) {
  const [screens, setScreens] = useState<BotScreen[]>([]);
  const [saved, setSaved] = useState<BotTexts>(EMPTY);
  const [draft, setDraft] = useState<BotTexts>(EMPTY);
  const [active, setActive] = useState('');
  const [editing, setEditing] = useState<string | null>(null); // מפתח השדה שנערך
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [menuOpen, setMenuOpen] = useState(true);

  useEffect(() => {
    if (!isOpen) return;
    setMessage('');
    fetchBotTexts()
      .then((r) => {
        setScreens(r.screens);
        setSaved(r.texts);
        setDraft(r.texts);
        setActive((a) => a || r.screens[0]?.id || '');
      })
      .catch((err) => setMessage(err?.message || 'הטעינה נכשלה'));
  }, [isOpen]);

  const dirty = useMemo(() => JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);
  const groups = useMemo(() => {
    const map = new Map<string, BotScreen[]>();
    for (const s of screens) map.set(s.group, [...(map.get(s.group) || []), s]);
    return [...map.entries()];
  }, [screens]);
  const screen = screens.find((s) => s.id === active);

  if (!isOpen) return null;

  const close = () => {
    if (dirty && !window.confirm('יש שינויים שלא נשמרו. לסגור בלי לשמור?')) return;
    onClose();
  };

  const startEdit = (key: string, current: string) => {
    setEditing(key);
    setValue(current);
  };

  const commit = (apply: (d: BotTexts, v: string) => BotTexts) => {
    setDraft((d) => apply(JSON.parse(JSON.stringify(d)), value));
    setEditing(null);
  };

  const save = async () => {
    setBusy(true);
    setMessage('');
    try {
      const r = await saveBotTextsApi(draft);
      setSaved(r.texts);
      setDraft(r.texts);
      setScreens(r.screens);
      setMessage('✅ נשמר. השינויים חלים מעכשיו על כל ההודעות של הבוט');
    } catch (err: any) {
      setMessage(err?.message || 'השמירה נכשלה');
    } finally {
      setBusy(false);
    }
  };

  const resetAll = () => {
    if (!window.confirm('לבטל את כל העריכות ולחזור לטקסטים המקוריים? (יחול אחרי שמירה)')) return;
    setDraft(EMPTY);
  };

  const editedCount = Object.keys(draft.lines).length + Object.keys(draft.buttons).length + Object.keys(draft.rows).length
    + Object.keys(draft.order).length + draft.hidden.length;

  // ---------- תצוגה ועריכה של כרטיס ----------
  const renderLines = (card: BotCard) =>
    card.text.split('\n').map((orig, i) => {
      const key = `line:${orig}`;
      const has = Object.prototype.hasOwnProperty.call(draft.lines, orig);
      const current = has ? draft.lines[orig] : orig;
      if (editing === key) {
        return (
          <div key={i} className="space-y-1 my-1">
            <textarea
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              rows={Math.min(5, Math.max(1, value.split('\n').length))}
              className="w-full bg-white text-slate-900 rounded-md p-1.5 text-sm border-2 border-emerald-500"
            />
            <div className="flex gap-1.5 text-[11px]">
              <button className="px-2 py-1 rounded bg-emerald-600 text-white cursor-pointer" onClick={() => commit((d, v) => {
                if (v === orig) delete d.lines[orig]; else d.lines[orig] = v;
                return d;
              })}>אישור</button>
              <button className="px-2 py-1 rounded bg-slate-600 text-white cursor-pointer" onClick={() => setEditing(null)}>ביטול</button>
              {has && <button className="px-2 py-1 rounded bg-amber-600 text-white cursor-pointer" onClick={() => commit((d) => { delete d.lines[orig]; return d; })}>החזר מקור</button>}
              <span className="text-slate-500 self-center">ריק = מחיקת השורה</span>
            </div>
          </div>
        );
      }
      if (has && current === '') {
        return (
          <button key={i} onClick={() => startEdit(key, '')} className="block w-full text-right text-xs text-rose-400 line-through opacity-70 cursor-pointer" title="שורה שנמחקה. לחץ להחזרה או לעריכה">
            {shown(orig) || ' '}
          </button>
        );
      }
      if (isDynamic(orig)) {
        return (
          <div key={i} className="min-h-[1.2em] text-slate-800 flex items-start gap-1" title="שורה עם נתונים של הנהג. לא ניתנת לעריכה">
            <span className="flex-1">{formatLine(current) }</span>
            <Lock className="w-3 h-3 text-slate-400 mt-1 shrink-0" />
          </div>
        );
      }
      return (
        <button
          key={i}
          onClick={() => startEdit(key, current)}
          className={`group block w-full text-right min-h-[1.2em] rounded px-0.5 cursor-text hover:bg-emerald-100 ${has ? 'bg-amber-100' : ''}`}
          title="לחץ לעריכה"
        >
          {current.split('\n').map((l, j) => <div key={j}>{formatLine(l) || ' '}</div>)}
        </button>
      );
    });

  const labelEditor = (orig: string, max = 24) => {
    const key = `btn:${orig}`;
    const current = draft.buttons[orig] || orig;
    if (editing === key) {
      return (
        <div className="flex gap-1 items-center">
          <input autoFocus value={value} maxLength={max} onChange={(e) => setValue(e.target.value)}
            className="flex-1 min-w-0 bg-white text-slate-900 rounded px-1.5 py-1 text-sm border-2 border-emerald-500" />
          <button className="px-2 py-1 rounded bg-emerald-600 text-white text-[11px] cursor-pointer" onClick={() => commit((d, v) => {
            const label = v.trim();
            if (!label || label === orig) delete d.buttons[orig]; else d.buttons[orig] = label;
            return d;
          })}>אישור</button>
          <button className="px-2 py-1 rounded bg-slate-600 text-white text-[11px] cursor-pointer" onClick={() => setEditing(null)}>ביטול</button>
        </div>
      );
    }
    return (
      <button onClick={() => startEdit(key, current)} className={`w-full cursor-pointer flex items-center justify-center gap-1 ${draft.buttons[orig] ? 'text-amber-600' : 'text-sky-600'}`} title="לחץ לשינוי שם הכפתור (חל על הכפתור בכל המסכים)">
        {current} <Pencil className="w-3 h-3 opacity-50" />
      </button>
    );
  };

  const moveRow = (sectionTitle: string, ids: string[], id: string, dir: -1 | 1) => {
    setDraft((d) => {
      const next = JSON.parse(JSON.stringify(d)) as BotTexts;
      const order = [...ids];
      const i = order.indexOf(id);
      const j = i + dir;
      if (j < 0 || j >= order.length) return d;
      [order[i], order[j]] = [order[j], order[i]];
      next.order[sectionTitle] = order;
      return next;
    });
  };

  const renderMenu = (card: BotCard) => {
    if (!card.menu) return null;
    return (
      <div className="mt-2 rounded-lg bg-white border border-slate-200 overflow-hidden">
        <button onClick={() => setMenuOpen((o) => !o)} className="w-full py-2 text-sky-600 text-sm font-semibold border-b border-slate-100 cursor-pointer">
          {draft.buttons[card.menu.label] || card.menu.label} {menuOpen ? '▲' : '▼'}
        </button>
        {menuOpen && card.menu.sections.map((sec) => {
          const order = draft.order[sec.title] || [];
          const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length + 1);
          const rows = sec.rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r.id) - rank(b.r.id) || a.i - b.i).map((x) => x.r);
          const ids = rows.map((r) => r.id);
          return (
            <div key={sec.title} className="px-2 py-1.5">
              <div className="text-[11px] font-bold text-emerald-700 mb-1">{sec.title}</div>
              {rows.map((r, idx) => {
                const hidden = draft.hidden.includes(r.id);
                const edit = draft.rows[r.id] || {};
                const titleKey = `row:${r.id}:title`;
                const descKey = `row:${r.id}:description`;
                const setRow = (field: 'title' | 'description', v: string) => (d: BotTexts) => {
                  const row = { ...(d.rows[r.id] || {}) };
                  const orig = field === 'title' ? r.title : r.description || '';
                  if (v.trim() === orig || (field === 'title' && !v.trim())) delete row[field]; else row[field] = field === 'title' ? v.trim() : v;
                  if (Object.keys(row).length) d.rows[r.id] = row; else delete d.rows[r.id];
                  return d;
                };
                return (
                  <div key={r.id} className={`flex items-center gap-1.5 py-1 border-b border-slate-100 last:border-0 ${hidden ? 'opacity-40' : ''}`}>
                    <div className="flex flex-col">
                      <button disabled={idx === 0} onClick={() => moveRow(sec.title, ids, r.id, -1)} className="text-slate-400 hover:text-slate-700 disabled:opacity-20 cursor-pointer" aria-label="למעלה"><ChevronUp className="w-3.5 h-3.5" /></button>
                      <button disabled={idx === rows.length - 1} onClick={() => moveRow(sec.title, ids, r.id, 1)} className="text-slate-400 hover:text-slate-700 disabled:opacity-20 cursor-pointer" aria-label="למטה"><ChevronDown className="w-3.5 h-3.5" /></button>
                    </div>
                    <div className="flex-1 min-w-0 text-right">
                      {editing === titleKey ? (
                        <input autoFocus value={value} maxLength={24} onChange={(e) => setValue(e.target.value)} onBlur={() => commit((d, v) => setRow('title', v)(d))}
                          onKeyDown={(e) => e.key === 'Enter' && commit((d, v) => setRow('title', v)(d))}
                          className="w-full bg-white text-slate-900 rounded px-1 text-sm border-2 border-emerald-500" />
                      ) : (
                        <button onClick={() => startEdit(titleKey, edit.title || r.title)} className={`block w-full text-right text-sm text-slate-900 cursor-text ${edit.title ? 'bg-amber-100' : ''}`}>{edit.title || r.title}</button>
                      )}
                      {editing === descKey ? (
                        <input autoFocus value={value} maxLength={72} onChange={(e) => setValue(e.target.value)} onBlur={() => commit((d, v) => setRow('description', v)(d))}
                          onKeyDown={(e) => e.key === 'Enter' && commit((d, v) => setRow('description', v)(d))}
                          className="w-full bg-white text-slate-900 rounded px-1 text-[11px] border-2 border-emerald-500" />
                      ) : (
                        <button onClick={() => startEdit(descKey, edit.description ?? r.description ?? '')} className={`block w-full text-right text-[11px] text-slate-500 cursor-text ${edit.description !== undefined ? 'bg-amber-100' : ''}`}>{(edit.description ?? r.description) || 'הוסף תיאור'}</button>
                      )}
                    </div>
                    <button
                      onClick={() => setDraft((d) => ({ ...d, hidden: hidden ? d.hidden.filter((x) => x !== r.id) : [...d.hidden, r.id] }))}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      title={hidden ? 'הצג בתפריט' : 'הסתר מהתפריט'}
                    >
                      {hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    );
  };

  const renderCard = (card: BotCard) => (
    <div className="max-w-sm mr-0 ml-auto">
      <div className="rounded-xl rounded-tr-none bg-white shadow px-3 py-2 text-sm text-slate-900 leading-relaxed">
        {renderLines(card)}
        <div className="text-[10px] text-slate-400 text-left mt-1">12:00</div>
      </div>
      {card.buttons?.length ? (
        <div className="mt-1 space-y-1">
          {card.buttons.map((b, i) => (
            <div key={i} className="rounded-lg bg-white shadow py-2 px-2 text-sm font-semibold text-center">
              {b.url ? <span className="text-sky-600">🔗 {shown(b.text)}</span> : labelEditor(b.text)}
            </div>
          ))}
        </div>
      ) : null}
      {renderMenu(card)}
    </div>
  );

  return (
    <div className="fixed inset-0 z-[60] bg-black/70 flex items-center justify-center p-2 sm:p-4" onClick={close}>
      <div className="bg-[#0e1622] border border-[#23354d] w-full max-w-6xl rounded-2xl shadow-2xl flex flex-col h-[94vh] overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="p-4 border-b border-[#1c2a3d] bg-[#121c2b] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-white">🤖 עורך הבוט</h2>
            <p className="text-xs text-slate-400">כל מסכי הבוט כמו שהנהג רואה. לחץ על שורה, כפתור או שורה בתפריט כדי לערוך. החצים משנים סדר, והעין מסתירה.</p>
          </div>
          <div className="flex items-center gap-2">
            {editedCount > 0 && (
              <button onClick={resetAll} className="px-3 py-2 rounded-lg bg-[#182333] hover:bg-[#202f45] border border-slate-700/50 text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer">
                <RotateCcw className="w-3.5 h-3.5" /> הכל למקור
              </button>
            )}
            <button onClick={save} disabled={!dirty || busy}
              className={`px-4 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${dirty && !busy ? 'bg-emerald-500 text-black cursor-pointer' : 'bg-slate-800 text-slate-500 cursor-not-allowed'}`}>
              <Save className="w-3.5 h-3.5" /> {busy ? 'שומר...' : 'שמור'}
            </button>
            <button onClick={close} className="w-8 h-8 rounded-lg bg-[#182333] hover:bg-[#202f45] border border-slate-700/50 flex items-center justify-center text-slate-300 cursor-pointer" aria-label="סגור">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        {message && <div className="px-4 py-2 text-xs text-emerald-300 border-b border-[#1c2a3d]">{message}</div>}

        <div className="flex flex-1 min-h-0">
          <nav className="w-56 shrink-0 border-l border-[#1c2a3d] overflow-y-auto p-2 space-y-3">
            {groups.map(([group, list]) => (
              <div key={group}>
                <div className="text-[11px] font-bold text-slate-500 px-2 mb-1">{group}</div>
                {list.map((s) => (
                  <button key={s.id} onClick={() => { setActive(s.id); setEditing(null); }}
                    className={`block w-full text-right px-2 py-1.5 rounded-lg text-xs cursor-pointer ${s.id === active ? 'bg-emerald-500/20 text-emerald-200' : 'text-slate-300 hover:bg-[#182333]'}`}>
                    {s.title}
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6" style={{ background: '#e5ddd5' }}>
            {!screen ? (
              <p className="text-slate-600 text-sm">{screens.length ? 'בחר מסך מהרשימה' : 'טוען...'}</p>
            ) : screen.error || !screen.original ? (
              <p className="text-rose-700 text-sm">לא ניתן להציג את המסך: {screen.error}</p>
            ) : (
              <div className="space-y-3">
                <div className="text-center text-[11px] text-slate-600 bg-white/70 rounded-full px-3 py-1 w-fit mx-auto">{screen.group} · {screen.title}</div>
                {renderCard(screen.original)}
                <p className="text-[11px] text-slate-600 text-center pt-4">
                  🔒 שורה נעולה מכילה נתונים של הנהג (שם, קוד, חיפוש). שם של כפתור משתנה בכל המסכים שבהם הוא מופיע.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

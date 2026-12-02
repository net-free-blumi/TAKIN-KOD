import React, { useEffect, useState } from 'react';

// חלון אישור ידידותי במקום חלון "האם אתה בטוח" של הדפדפן.
// שימוש: if (!(await askConfirm('למחוק?'))) return;
type Req = { text: string; danger: boolean; yes: string; resolve: (ok: boolean) => void };
let push: ((r: Req) => void) | null = null;

export function askConfirm(text: string, opts: { danger?: boolean; yes?: string } = {}): Promise<boolean> {
  if (!push) return Promise.resolve(window.confirm(text));
  return new Promise((resolve) => push!({ text, danger: opts.danger ?? false, yes: opts.yes || 'כן', resolve }));
}

export function ConfirmHost() {
  const [req, setReq] = useState<Req | null>(null);
  useEffect(() => {
    push = setReq;
    return () => { push = null; };
  }, []);
  const answer = (ok: boolean) => {
    req?.resolve(ok);
    setReq(null);
  };
  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') answer(false);
      if (e.key === 'Enter') answer(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  if (!req) return null;
  return (
    <div dir="rtl" onClick={() => answer(false)} className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm bg-[#0e1622] border border-[#213247] rounded-2xl p-5 shadow-2xl text-center space-y-4">
        <p className="text-[#e8eef7] text-[15px] leading-relaxed whitespace-pre-line">{req.text}</p>
        <div className="flex gap-2">
          <button
            autoFocus
            onClick={() => answer(true)}
            className={`flex-1 py-2.5 rounded-xl font-bold cursor-pointer ${req.danger ? 'bg-rose-500 hover:bg-rose-400 text-white' : 'bg-emerald-500 hover:bg-emerald-400 text-[#06121f]'}`}
          >
            {req.yes}
          </button>
          <button onClick={() => answer(false)} className="flex-1 py-2.5 rounded-xl font-bold cursor-pointer bg-[#1a2738] hover:bg-[#223247] text-[#c9d6e6] border border-[#2a3c52]">
            לא
          </button>
        </div>
      </div>
    </div>
  );
}

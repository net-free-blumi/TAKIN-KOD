import React from 'react';
import { Users, ChevronLeft } from 'lucide-react';
import { ApprovedUser } from '../types.ts';

// במסך הראשי: כל הנהגים במבט אחד (מחובר לוואטסאפ? מחפש?). לחיצה פותחת את כרטיס הנהג המלא
interface Props {
  users: ApprovedUser[];
  onOpenDriver: (phone: string) => void;
}

export const DriversOverviewCard: React.FC<Props> = ({ users, onOpenDriver }) => {
  const connected = users.filter((u) => u.connectionStatus === 'connected').length;
  const searching = users.filter((u) => u.searchState?.active).length;
  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-b from-[#121822] to-[#0d131c] border border-[#1e2a3b] shadow-lg">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
            <Users className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">הנהגים שלי</h3>
            <p className="text-[11px] text-slate-400">
              {connected}/{users.length} מחוברים · {searching} מחפשים עכשיו · לחץ על נהג לכל הפרטים
            </p>
          </div>
        </div>
      </div>
      <div className="space-y-1.5 max-h-80 overflow-y-auto">
        {users.map((u) => {
          const on = u.connectionStatus === 'connected';
          const active = Boolean(u.searchState?.active);
          return (
            <button
              key={u.phone}
              onClick={() => onOpenDriver(u.phone)}
              className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#0b111a] border border-[#1b2737] hover:border-amber-500/40 hover:bg-[#111a27] transition-colors cursor-pointer text-right"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${on ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]' : 'bg-rose-500/80'}`}
                  title={on ? 'וואטסאפ מחובר' : 'וואטסאפ לא מחובר'}
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-100 truncate">{u.name || 'נהג'}</div>
                  <div className="text-[10px] font-mono text-slate-500">{u.phone}</div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    active ? 'bg-amber-500/15 border-amber-500/40 text-amber-200' : 'bg-slate-800/70 border-slate-700 text-slate-400'
                  }`}
                >
                  {active ? `🔎 ${u.searchState?.displayText || 'מחפש'}`.slice(0, 28) : 'תפוס'}
                </span>
                <ChevronLeft className="w-4 h-4 text-slate-500" />
              </div>
            </button>
          );
        })}
        {!users.length && <p className="text-xs text-slate-400 py-4 text-center">אין נהגים מאושרים עדיין</p>}
      </div>
    </div>
  );
};

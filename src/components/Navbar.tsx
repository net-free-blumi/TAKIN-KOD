import React from 'react';
import { 
  Wifi, 
  WifiOff, 
  Search, 
  Radio, 
  Server, 
  RefreshCw, 
  LogOut, 
  Settings, 
  Layers, 
  SlidersHorizontal,
  Sparkles,
  Tag,
  Scissors,
  Bot,
  Users,
  Bug,
  Megaphone,
  Scale,
  BarChart3,
  Send,
  UserRound,
} from 'lucide-react';
import { WhatsAppState, DriverState, ConnectionConfig, ApprovedUser } from '../types.ts';
import { Logo } from './Logo.tsx';

interface NavbarProps {
  wa: WhatsAppState;
  search: DriverState;
  isApiConnected: boolean;
  isRefreshing: boolean;
  config: ConnectionConfig;
  pendingUsersCount?: number;
  approvedUsers?: ApprovedUser[];
  selectedDriverPhone?: string;
  errorsCount?: number;
  onSelectDriverPhone?: (phone: string) => void;
  onRefresh: () => void;
  onOpenConnectionModal: () => void;
  onOpenRadarModal?: () => void;
  onOpenAnalyticsModal?: () => void;
  onOpenDriverProfile?: () => void;
  onOpenNetlifyModal?: () => void;
  onOpenShortcutsModal: () => void;
  onOpenSpamModal: () => void;
  onOpenAiHandoffModal: () => void;
  onOpenUsersModal: () => void;
  onOpenTelegramModal?: () => void;
  onOpenBroadcastModal?: () => void;
  onOpenAppLinkBroadcast?: () => void;
  onOpenBotEditor?: () => void;
  onOpenBillingModal?: () => void;
  onOpenSupportModal?: () => void;
  supportUnread?: number;
  onOpenBugModal?: () => void;
  onOpenLegalModal?: (tab?: 'about' | 'accessibility' | 'terms' | 'privacy') => void;
  onLogout: () => void;
  onToggleDemoMode: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  wa,
  search,
  isApiConnected,
  isRefreshing,
  config,
  pendingUsersCount = 0,
  approvedUsers = [],
  selectedDriverPhone = '',
  errorsCount = 0,
  onSelectDriverPhone,
  onRefresh,
  onOpenConnectionModal,
  onOpenRadarModal,
  onOpenAnalyticsModal,
  onOpenDriverProfile,
  onOpenNetlifyModal,
  onOpenShortcutsModal,
  onOpenSpamModal,
  onOpenAiHandoffModal,
  onOpenUsersModal,
  onOpenTelegramModal,
  onOpenBroadcastModal,
  onOpenAppLinkBroadcast,
  onOpenBotEditor,
  onOpenBillingModal,
  onOpenSupportModal,
  supportUnread = 0,
  onOpenBugModal,
  onOpenLegalModal,
  onLogout,
  onToggleDemoMode,
}) => {
  return (
    <header className="border-b border-[#223044] bg-[#0c121a]/90 backdrop-blur-md sticky top-0 z-30">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2.5">
        {/* Brand & Driver Selector */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Logo size="sm" showText={true} subtitle="מערכת ניהול וסינון נסיעות חכמה · חיבור רב-נהגים" />
            <span className="px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300 font-mono text-[11px] font-black tracking-wide shadow-sm" title="מספר גרסה עדכנית של המערכת">
              v3.8.0
            </span>
          </div>

          {/* Quick Driver Selector Dropdown */}
          {approvedUsers.length > 0 && (
            <div className="flex items-center gap-1.5 bg-[#121926] border border-[#233348] hover:border-amber-500/40 rounded-xl px-2.5 py-1 text-xs transition-colors">
              <span className="text-slate-400 font-medium text-[11px] hidden md:inline">סינון לפי נהג:</span>
              <select
                value={selectedDriverPhone}
                onChange={(e) => onSelectDriverPhone?.(e.target.value)}
                className="bg-transparent text-amber-300 font-bold focus:outline-none cursor-pointer text-xs"
                title="בחר נהג לצפייה בחיפוש, לוגים וסטטוס אישי"
              >
                <option value="" className="bg-[#0c121a] text-slate-300">👥 כל הנהגים (מבט כולל)</option>
                {approvedUsers.map((u) => (
                  <option key={u.phone} value={u.phone} className="bg-[#0c121a] text-white">
                    {u.name || 'נהג'} ({u.phone}) {u.connectionStatus === 'connected' ? '🟢 מחובר' : '🔴 לא מחובר'}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Status Badges */}
        <div className="flex flex-wrap items-center gap-2">
          {/* API Status */}
          {/* API Status Badge (Static indicator - no IP config modal needed) */}
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
              isApiConnected
                ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-300'
                : 'bg-rose-950/40 border-rose-500/30 text-rose-300 animate-pulse'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isApiConnected
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
                  : 'bg-rose-400'
              }`}
            />
            <span className="flex items-center gap-1">
              <Server className="w-3 h-3 opacity-70" />
              {isApiConnected ? 'שרת מחובר' : 'שרת מנותק'}
            </span>
          </div>

          {/* WhatsApp Status */}
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
              wa.connected
                ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-300'
                : 'bg-rose-950/30 border-rose-500/30 text-rose-300'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                wa.connected ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-rose-400'
              }`}
            />
            <span className="flex items-center gap-1">
              {wa.connected ? <Wifi className="w-3 h-3 opacity-75" /> : <WifiOff className="w-3 h-3 opacity-75" />}
              {wa.connected ? 'וואטסאפ מחובר' : 'וואטסאפ מנותק'}
            </span>
          </div>

          {/* Search Status */}
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
              search.active
                ? 'bg-amber-950/40 border-amber-500/40 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.15)]'
                : 'bg-slate-900 border-slate-700/60 text-slate-400'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                search.active ? 'bg-amber-400 animate-ping' : 'bg-slate-500'
              }`}
            />
            <span className="flex items-center gap-1">
              <Radio className="w-3 h-3 opacity-80" />
              {search.active ? 'חיפוש פעיל' : 'מצב שינה / תפוס'}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Live Rides Radar Modal Button */}
          {onOpenRadarModal && (
            <button
              onClick={onOpenRadarModal}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-gradient-to-r from-amber-500/20 via-emerald-500/20 to-teal-500/20 hover:from-amber-500/30 hover:to-emerald-500/30 border border-emerald-500/50 text-emerald-200 hover:text-white shadow-[0_0_15px_rgba(16,185,129,0.25)] transition-all cursor-pointer relative group"
              title="פתיחת רדאר נסיעות חי במסך מלא - צפייה, מדידת מרחק ותפיסה מהירה דרך האתר"
            >
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
              <span className="font-bold">רדאר נסיעות חי</span>
              <span className="px-1.5 py-0.2 rounded text-[10px] bg-emerald-500/30 text-emerald-300 font-mono font-black border border-emerald-500/40 hidden sm:inline">
                LIVE
              </span>
            </button>
          )}

          {/* Users & Approval Management */}
          <button
            onClick={onOpenUsersModal}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#141d29] hover:bg-[#1a2535] border border-teal-500/30 text-teal-300 hover:text-teal-200 transition-colors cursor-pointer relative"
            title="ניהול משתמשים, אישור נהגים חדשים ומניעת ספאם"
          >
            <Users className="w-3.5 h-3.5" />
            <span className="hidden md:inline">אישור משתמשים</span>
            {pendingUsersCount > 0 && (
              <span className="w-4 h-4 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black flex items-center justify-center animate-pulse">
                {pendingUsersCount}
              </span>
            )}
          </button>

          {/* Broadcast to Drivers */}
          <button
            onClick={onOpenBroadcastModal}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-950/40 hover:bg-emerald-900/50 border border-emerald-500/40 text-emerald-300 hover:text-emerald-200 transition-colors cursor-pointer"
            title="שידור הודעת וואטסאפ מרוכזת לכל הנהגים בלחיצה אחת"
          >
            <Megaphone className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden sm:inline">שידור לנהגים</span>
          </button>

          {/* קישור קבוע להורדת אפליקציית הנהגים, לשליחה לכל הנהגים */}
          {onOpenAppLinkBroadcast && (
            <button
              onClick={onOpenAppLinkBroadcast}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-950/40 hover:bg-amber-900/50 border border-amber-500/40 text-amber-300 hover:text-amber-200 transition-colors cursor-pointer"
              title="שליחת קישור להורדת תפסתי בוט לכל הנהגים"
            >
              <span aria-hidden="true">📲</span>
              <span className="hidden sm:inline">קישור לאפליקציה</span>
            </button>
          )}

          {/* עורך הבוט: הדמיה ועריכה של כל המסכים */}
          {onOpenBotEditor && (
            <button
              onClick={onOpenBotEditor}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-950/40 hover:bg-sky-900/50 border border-sky-500/40 text-sky-300 hover:text-sky-200 transition-colors cursor-pointer"
              title="עורך הבוט: הדמיה של כל המסכים, עריכת טקסטים, כפתורים וסדר התפריט"
            >
              <span aria-hidden="true">🤖</span>
              <span className="hidden sm:inline">עורך הבוט</span>
            </button>
          )}

          {/* מנויים ותשלומים */}
          {onOpenBillingModal && (
            <button
              onClick={onOpenBillingModal}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-950/40 hover:bg-emerald-900/50 border border-emerald-500/40 text-emerald-300 hover:text-emerald-200 transition-colors cursor-pointer"
              title="מנויים: הגדרות, נהגים, תשלומים והודעת פתיחה"
            >
              <span aria-hidden="true">💳</span>
              <span className="hidden sm:inline">מנויים</span>
            </button>
          )}

          {/* פניות של נהגים */}
          {onOpenSupportModal && (
            <button
              onClick={onOpenSupportModal}
              className="relative inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-950/40 hover:bg-amber-900/50 border border-amber-500/40 text-amber-300 hover:text-amber-200 transition-colors cursor-pointer"
              title="פניות של נהגים מהאפליקציה: קריאה ותשובה"
            >
              <span aria-hidden="true">📩</span>
              <span className="hidden sm:inline">פניות</span>
              {supportUnread > 0 && (
                <span className="absolute -top-1.5 -left-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold leading-[18px] text-center">{supportUnread}</span>
              )}
            </button>
          )}

          {/* Telegram Connection Button */}
          {onOpenTelegramModal && (
            <button
              onClick={onOpenTelegramModal}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-950/40 hover:bg-sky-900/50 border border-sky-500/40 text-sky-300 hover:text-sky-200 transition-colors cursor-pointer"
              title="חיבור וסנכרון חשבונות טלגרם של נהגים לסריקת קבוצות במקביל"
            >
              <Send className="w-3.5 h-3.5 text-sky-400 -rotate-45" />
              <span className="hidden sm:inline">חיבור טלגרם</span>
            </button>
          )}

          {/* כרטיס נהג: כל המידע על נהג אחד */}
          {onOpenDriverProfile && (
            <button
              onClick={onOpenDriverProfile}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 hover:text-white transition-all cursor-pointer"
              title="בחר נהג וראה עליו הכל: חיפושים, נסיעות, קבוצות, חיבור, דיסק ומנוי"
            >
              <UserRound className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">כרטיס נהג</span>
            </button>
          )}

          {/* Analytics & Charts Modal Button */}
          {onOpenAnalyticsModal && (
            <button
              onClick={onOpenAnalyticsModal}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-blue-500/15 to-indigo-500/15 hover:from-blue-500/25 hover:to-indigo-500/25 border border-blue-500/40 text-blue-200 hover:text-white transition-all cursor-pointer"
              title="גרפים, ניתוח חיפושי נהגים, זמנים ממוצעים ושעות עומס"
            >
              <BarChart3 className="w-3.5 h-3.5 text-blue-400" />
              <span className="hidden sm:inline">גרפים ונתונים</span>
              <span className="px-1.5 py-0.2 rounded text-[9px] bg-blue-500/30 text-blue-300 font-bold border border-blue-500/40 hidden md:inline">
                חדש
              </span>
            </button>
          )}

          {/* City Shortcuts Button */}
          <button
            onClick={onOpenShortcutsModal}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#141d29] hover:bg-[#1a2535] border border-[#233348] text-amber-300 hover:text-amber-200 transition-colors cursor-pointer"
            title="ניהול קיצורי ערים (ים, שמש, בב, צמצם)"
          >
            <Tag className="w-3.5 h-3.5" />
            <span className="hidden md:inline">קיצורי ערים</span>
          </button>

          {/* Spam Cleaner Button */}
          <button
            onClick={onOpenSpamModal}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#141d29] hover:bg-[#1a2535] border border-[#233348] text-rose-300 hover:text-rose-200 transition-colors cursor-pointer"
            title="חיתוך ספאם וקישורים מיותרים מההודעות"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span className="hidden md:inline">ניקוי ספאם</span>
          </button>

          {/* Bug Tracker Button */}
          <button
            onClick={onOpenBugModal}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
              errorsCount > 0
                ? 'bg-rose-950/60 hover:bg-rose-900/60 border-rose-500/40 text-rose-300 shadow-[0_0_10px_rgba(244,63,94,0.2)]'
                : 'bg-[#141d29] hover:bg-[#1a2535] border-[#233348] text-slate-300 hover:text-white'
            }`}
            title="יומן באגים ושגיאות מערכת בזמן אמת"
          >
            <Bug className={`w-3.5 h-3.5 ${errorsCount > 0 ? 'text-rose-400 animate-pulse' : 'text-slate-400'}`} />
            <span className="hidden sm:inline">באגים</span>
            {errorsCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center animate-pulse">
                {errorsCount}
              </span>
            )}
          </button>

          {/* AI Handoff Button */}
          <button
            onClick={onOpenAiHandoffModal}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-purple-950/40 hover:bg-purple-900/40 border border-purple-500/40 text-purple-300 hover:text-purple-200 transition-colors cursor-pointer"
            title="העתק סיכום מלא להעברה לקלוד בוט או ל-Gemini"
          >
            <Bot className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">סיכום ל-AI</span>
          </button>

          {/* Legal & About info button */}
          <button
            onClick={() => onOpenLegalModal?.('about')}
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#141d29] hover:bg-[#1a2535] border border-[#233348] text-slate-300 hover:text-white transition-colors cursor-pointer"
            title="אודות המערכת, נגישות ותנאי שימוש"
          >
            <Scale className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden xl:inline">אודות ומשפט</span>
          </button>


          {/* Manual refresh */}
          <button
            onClick={onRefresh}
            disabled={isRefreshing}
            className="p-1.5 rounded-lg text-xs font-medium bg-[#141d29] hover:bg-[#1a2535] border border-[#233348] text-slate-300 hover:text-white transition-colors cursor-pointer"
            title="רענן נתונים כעת"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-amber-400' : ''}`} />
          </button>

          {/* Logout */}
          <button
            onClick={onLogout}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 hover:text-rose-200 transition-colors cursor-pointer"
            title="התנתק מהפאנל"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">יציאה</span>
          </button>
        </div>
      </div>
    </header>
  );
};

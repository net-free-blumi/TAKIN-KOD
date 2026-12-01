import React from 'react';
import { Cpu, HardDrive, Clock, MessageSquareText, TrendingUp, CheckCircle, Ban, Copy } from 'lucide-react';
import { ServerMetrics, BotStats } from '../types.ts';

interface StatsCardsProps {
  server: ServerMetrics;
  stats: BotStats;
}

function formatUptime(seconds?: number): string {
  if (!seconds || seconds <= 0) return '0 דקות';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  const parts = [];
  if (days > 0) parts.push(`${days} ימים`);
  if (hours > 0) parts.push(`${hours} שעות`);
  if (minutes > 0 || parts.length === 0) parts.push(`${minutes} דקות`);
  return parts.join(', ');
}

export const StatsCards: React.FC<StatsCardsProps> = ({ server, stats }) => {
  const cpuVal = parseFloat(server.cpuLoad || '0');
  const cores = server.cores || 1;
  const normalizedLoad = cpuVal / cores;
  const isRecentReboot = (server.uptime || 0) < 900;
  const cpuPercent = Math.min(100, Math.max(5, Math.round(normalizedLoad * 50)));

  let cpuStatusLabel = 'תקין ומאוזן';
  let cpuStatusColor = 'text-teal-400';
  let cpuBarColor = 'bg-gradient-to-r from-teal-400 to-emerald-400';

  if (isRecentReboot && cpuVal > 1.0) {
    cpuStatusLabel = 'אתחול שרת (יורד כעת)';
    cpuStatusColor = 'text-amber-300';
    cpuBarColor = 'bg-gradient-to-r from-amber-400 to-teal-400';
  } else if (normalizedLoad >= 1.5) {
    cpuStatusLabel = 'עומס רגעי';
    cpuStatusColor = 'text-rose-400';
    cpuBarColor = 'bg-gradient-to-r from-amber-400 to-rose-400';
  } else if (normalizedLoad >= 0.9) {
    cpuStatusLabel = 'פעיל';
    cpuStatusColor = 'text-amber-400';
    cpuBarColor = 'bg-gradient-to-r from-teal-400 to-amber-400';
  }

  const ramPercent = Math.min(100, Math.max(4, server.ramPercentage || 0));

  const totalScanned = stats.scanned || 0;
  const sentPercent = totalScanned > 0 ? ((stats.sent / totalScanned) * 100).toFixed(0) : '0';
  const rejectedPercent = totalScanned > 0 ? ((stats.rejected / totalScanned) * 100).toFixed(0) : '0';
  const dupsPercent = totalScanned > 0 ? ((stats.duplicates / totalScanned) * 100).toFixed(0) : '0';

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {/* CPU Card */}
      <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-b from-[#121822] to-[#0d131c] border border-[#1e2a3b] shadow-lg relative overflow-hidden group hover:border-[#2e405a] transition-all">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-slate-400">מעבד · עומס דקה ({cores} ליבות)</span>
          <div className="p-1.5 rounded-lg bg-teal-500/10 text-teal-400 border border-teal-500/20">
            <Cpu className="w-4 h-4" />
          </div>
        </div>
        <div className="flex items-baseline gap-2 my-1">
          <div className="text-2xl sm:text-3xl font-extrabold font-mono text-white tracking-tight">
            {server.cpuLoad || '—'}
          </div>
          <span className={`text-xs font-bold font-sans ${cpuStatusColor}`}>
            {cpuStatusLabel}
          </span>
        </div>
        {/* Progress bar */}
        <div className="w-full h-1.5 bg-[#172230] rounded-full overflow-hidden my-2.5">
          <div
            className={`h-full transition-all duration-500 ${cpuBarColor}`}
            style={{ width: `${cpuPercent}%` }}
          />
        </div>
        <div className="text-[11px] text-slate-400 flex items-center justify-between">
          <span>עומס 15 דק': <strong className="text-emerald-400 font-mono">{server.loadAvg?.[2] || '0.20'}</strong></span>
          <span className="font-mono text-slate-400 text-[10px]">
            {isRecentReboot ? 'זינוק זמני לאחר אתחול' : (server.loadAvg && server.loadAvg.length > 0 ? server.loadAvg.join(', ') : '—')}
          </span>
        </div>
        {server.health?.avg10m && (
          <div
            className="text-[11px] text-slate-400 flex items-center justify-between mt-1"
            title="כמה מעבד הבוט עצמו צורך, וכמה זמן הודעה מחכה לפני שהיא מעובדת (ממוצע 10 דקות). מעל שנייה ברציפות - נשלחת התראה לקבוצת התיקונים"
          >
            <span>הבוט: <strong className="text-slate-200 font-mono">{server.health.avg10m.cpuPct}%</strong> מעבד</span>
            <span>
              עיכוב:{' '}
              <strong className={`font-mono ${server.health.avg10m.lagMs >= 500 ? 'text-rose-400' : 'text-emerald-400'}`}>
                {server.health.avg10m.lagMs}ms
              </strong>
            </span>
          </div>
        )}
      </div>

      {/* RAM Card */}
      <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-b from-[#121822] to-[#0d131c] border border-[#1e2a3b] shadow-lg relative overflow-hidden group hover:border-[#2e405a] transition-all">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-slate-400">זיכרון RAM בוט</span>
          <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-400 border border-blue-500/20">
            <HardDrive className="w-4 h-4" />
          </div>
        </div>
        <div className="flex items-baseline gap-2 my-1">
          <div className="text-2xl sm:text-3xl font-extrabold font-mono text-white tracking-tight">
            {server.ramUsageMB ? `${server.ramUsageMB} MB` : '—'}
          </div>
          <span className="text-xs text-blue-400 font-mono">
            {server.ramPercentage ? `${server.ramPercentage}% כללי` : ''}
          </span>
        </div>
        {/* Progress bar */}
        <div className="w-full h-1.5 bg-[#172230] rounded-full overflow-hidden my-2.5">
          <div
            className="h-full bg-gradient-to-r from-blue-400 to-indigo-400 transition-all duration-500"
            style={{ width: `${ramPercent}%` }}
          />
        </div>
        <div className="text-[11px] text-slate-400 flex items-center justify-between">
          <span>שימוש שרת כללי:</span>
          <span className="font-mono text-slate-300">
            {server.ramUsedMB && server.ramTotalMB
              ? `${server.ramUsedMB} / ${server.ramTotalMB} MB`
              : '—'}
          </span>
        </div>
        {server.health?.disk && (
          <div
            className="text-[11px] text-slate-400 flex items-center justify-between mt-1"
            title="מקום פנוי בדיסק, ומקומות פנויים לקבצים (כל נהג צובר הרבה קבצי מפתחות קטנים של וואטסאפ). מתחת ל-3GB או 15% - נשלחת התראה"
          >
            <span>דיסק פנוי: <strong className={`font-mono ${server.health.disk.freeGB <= 5 ? 'text-rose-400' : 'text-slate-200'}`}>{server.health.disk.freeGB}GB</strong></span>
            <span>קבצים: <strong className={`font-mono ${server.health.disk.freeInodesPct <= 25 ? 'text-rose-400' : 'text-slate-200'}`}>{server.health.disk.freeInodesPct}% פנוי</strong></span>
          </div>
        )}
      </div>

      {/* Uptime Card */}
      <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-b from-[#121822] to-[#0d131c] border border-[#1e2a3b] shadow-lg relative overflow-hidden group hover:border-[#2e405a] transition-all">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-slate-400">זמן ריצה רציף</span>
          <div className="p-1.5 rounded-lg bg-amber-500/10 text-amber-400 border border-amber-500/20">
            <Clock className="w-4 h-4" />
          </div>
        </div>
        <div className="my-1">
          <div className="text-lg sm:text-xl font-bold text-white tracking-tight truncate">
            {formatUptime(server.uptime)}
          </div>
        </div>
        <div className="w-full h-1.5 bg-[#172230] rounded-full overflow-hidden my-2.5">
          <div className="h-full bg-gradient-to-r from-amber-400 to-yellow-300 w-full animate-pulse" />
        </div>
        <div className="text-[11px] text-slate-400 flex items-center justify-between font-mono">
          <span>מנוע PM2:</span>
          <span className="text-amber-300/90 truncate max-w-[140px]">
            {server.pm2 || 'wa-bot'} · {server.node || 'Node'}
          </span>
        </div>
      </div>

      {/* Scanned Messages Card */}
      <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-b from-[#121822] to-[#0d131c] border border-[#1e2a3b] shadow-lg relative overflow-hidden group hover:border-[#2e405a] transition-all">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-slate-400">הודעות שנסרקו היום</span>
          <div className="p-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <MessageSquareText className="w-4 h-4" />
          </div>
        </div>
        <div className="flex items-baseline gap-2 my-1">
          <div className="text-2xl sm:text-3xl font-extrabold font-mono text-white tracking-tight">
            {totalScanned.toLocaleString()}
          </div>
          <span className="text-xs text-emerald-400 flex items-center gap-0.5">
            <TrendingUp className="w-3 h-3" />
            פעיל
          </span>
        </div>
        {/* Multi-segment bar */}
        <div className="w-full h-1.5 bg-[#172230] rounded-full overflow-hidden my-2.5 flex">
          <div className="bg-emerald-400 h-full" style={{ width: `${sentPercent}%` }} title={`נשלחו: ${sentPercent}%`} />
          <div className="bg-rose-400 h-full" style={{ width: `${rejectedPercent}%` }} title={`נדחו: ${rejectedPercent}%`} />
          <div className="bg-amber-400 h-full" style={{ width: `${dupsPercent}%` }} title={`כפילויות: ${dupsPercent}%`} />
        </div>
        <div className="text-[11px] text-slate-300 flex items-center justify-between">
          <span className="text-emerald-400 font-medium">✓ {stats.sent} נשלחו</span>
          <span className="text-rose-400/90 font-medium">✕ {stats.rejected} נדחו</span>
          <span className="text-amber-400/90 font-medium">⧉ {stats.duplicates} כפול</span>
        </div>
      </div>
    </div>
  );
};

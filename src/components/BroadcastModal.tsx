import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  Send,
  Megaphone,
  Users,
  Radio,
  CheckCheck,
  Sparkles,
  Bold,
  Italic,
  Strikethrough,
  Code,
  Copy,
  Check,
  AlertCircle,
  RefreshCw,
  MessageSquare,
  Paperclip,
  Image as ImageIcon,
  Film,
  FileText,
  Music,
  Trash2,
  Search,
  UserCheck,
} from 'lucide-react';
import { ApprovedUser } from '../types.ts';
import { StatusViewsPanel } from './StatusViewsPanel.tsx';
import {
  BroadcastTarget,
  BroadcastExtra,
  BroadcastProgress,
  BroadcastMedia,
  BroadcastMediaKind,
  BROADCAST_MAX_FILE,
  broadcastKindOf,
  uploadBroadcastFile,
} from '../services/api.ts';

type SendResult = { ok: boolean; total?: number; sentCount?: number; failedCount?: number; error?: string };

interface BroadcastModalProps {
  isOpen: boolean;
  onClose: () => void;
  // 'app': ההודעה עם הקישור להורדת האפליקציה, לכל הנהגים
  preset?: 'app' | null;
  approvedUsers: ApprovedUser[];
  activeSessionsCount: number;
  onSendBroadcast: (
    message: string,
    targetType: BroadcastTarget,
    extra: BroadcastExtra,
    onProgress: (p: BroadcastProgress) => void
  ) => Promise<SendResult>;
}

// קובץ מצורף: מועלה לשרת מיד כשבוחרים אותו
interface Attachment {
  key: string;
  file: File;
  kind: BroadcastMediaKind;
  previewUrl: string | null;
  thumb: string | null;
  progress: number;
  media: BroadcastMedia | null;
  error: string | null;
}

const MAX_ATTACHMENTS = 10;

// הקישור הקבוע לדף ההורדה. תמיד מוריד את הגרסה האחרונה
// אותם צבעים כמו בשרת (broadcast-media.js STATUS_COLORS)
const STATUS_COLORS = ['#0F766E', '#1D4ED8', '#7C3AED', '#B91C1C', '#C2410C', '#111827'];

const appLinkMessage = () =>
  `📲 *תפסתי בוט · נסיעות לנהגים - הגרסה האחרונה*\n\n` +
  `נסיעות מהקבוצות שלך עם התראה והקראה, מרחק וזמן הגעה, צ'אט עם הסדרן, ו*הפצת נסיעות* שלך לקבוצות.\n\n` +
  `⬇️ *להורדה:*\n${typeof window !== 'undefined' ? window.location.origin : 'https://nsiot.vercel.app'}/app\n\n` +
  `נכנסים עם מספר הטלפון ועם הקוד שהבוט שולח כאן. כבר מותקנת? מתקינים מעליה, שום דבר לא נמחק.`;

// עדכון חדש לאפליקציה: מה חדש מתוך public/app-version.json, שמתעדכן בכל גרסה (driver-app/release.mjs)
interface AppVersionInfo { version: string; notes?: string[] }
const appUpdateMessage = (info: AppVersionInfo | null) => {
  const link = `${typeof window !== 'undefined' ? window.location.origin : 'https://nsiot.vercel.app'}/app`;
  const notes = (info?.notes || []).slice(0, 8).join('\n');
  return (
    `📲 *אם לא הורדתם את האפליקציה, רוצו עכשיו להוריד!*\n` +
    `אם הורדתם, ממליץ לכם מאוד לעדכן לגרסה החדשה${info?.version ? ` (${info.version})` : ''}.\n\n` +
    `*נוספו תיקונים חדשים:*\n` +
    (notes ? `${notes}\n\n` : '\n') +
    `⬇️ *קישור לעדכון:*\n${link}\n\n` +
    `בהצלחה,\nנסיעות בוט 🚕`
  );
};

const PRESET_TEMPLATES = [
  {
    title: '🆕 עדכון לאפליקציה',
    text: '',
    appUpdate: true,
  },
  {
    title: '📲 קישור לאפליקציה',
    text: appLinkMessage(),
  },
  {
    title: '📢 עדכון גרסה ושדרוג',
    text: `🚕 *שלום לכל נהגי תפסתי בוט!*\n\nביצענו שדרוג מקיף בשרת הבוט:\n• סינון משופר ומדויק יותר של נסיעות\n• הוספת עשרות מוקדים ושכונות חדשות\n• מניעה מוחלטת של הודעות לא רלוונטיות\n\nלהפעלת חיפוש חדש: שלח למשל *פנוי שמש* או *שמש צמצם*.\nנסיעה בטוחה ומפרנסת! 🍀`
  },
  {
    title: '🌙 תזכורת תחזוקה לילית',
    text: `🌙 *תזכורת שגרתית לכל הנהגים*\n\nהחיפושים מתאפסים אוטומטית בכל לילה ב-*02:00* למניעת עומסים.\nבבוקר, פשוט שלחו הודעה קצרה (למשל: *פנוי שמש*) והבוט יחזור לסרוק עבורכם נסיעות מיד.`
  },
  {
    title: '⚠️ הודעה דחופה לנהגים',
    text: `⚠️ *הודעה חשובה לכלל הנהגים*\n\nשימו לב: הקפידו לבדוק את פרטי הנסיעה והסדרן לפני לקיחת הנסיעה.\nלדיווח על נסיעה שגויה או באג: פשוט סמנו 👎 על הודעת הנסיעה שהבוט שלח.`
  },
  {
    title: '☀️ בוקר טוב וברכת פרנסה',
    text: `☀️ *בוקר טוב ושבוע מבורך לכל הנהגים!* 🚕\n\nהבוט סורק במלוא המרץ בכל קבוצות הנסיעות המובילות.\nרוצים לקבל נסיעות? שלחו עכשיו:\n• *פנוי שמש* (פנימי בית שמש)\n• *שמש צמצם* (פנימי ויוצא)\n• *פ ים שמש* (מירושלים לשמש)\n\nיום מוצלח ומלא פרנסה בשפע! 🙏`
  }
];

const formatSize = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;

const KIND_LABEL: Record<BroadcastMediaKind, string> = {
  image: 'תמונה',
  video: 'סרטון',
  audio: 'הקלטה',
  document: 'קובץ',
};

const KindIcon: React.FC<{ kind: BroadcastMediaKind; className?: string }> = ({ kind, className }) => {
  if (kind === 'image') return <ImageIcon className={className} />;
  if (kind === 'video') return <Film className={className} />;
  if (kind === 'audio') return <Music className={className} />;
  return <FileText className={className} />;
};

// תמונה קטנה (JPEG) לתצוגה המקדימה בוואטסאפ. לסרטון: פריים מהשנייה הראשונה
function makeThumb(url: string, kind: BroadcastMediaKind): Promise<string | null> {
  const draw = (source: CanvasImageSource, w: number, h: number) => {
    if (!w || !h) return null;
    const scale = Math.min(1, 240 / Math.max(w, h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.6);
  };
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 8000);
    const done = (v: string | null) => { clearTimeout(timer); resolve(v); };
    try {
      if (kind === 'image') {
        const img = new Image();
        img.onload = () => done(draw(img, img.naturalWidth, img.naturalHeight));
        img.onerror = () => done(null);
        img.src = url;
      } else if (kind === 'video') {
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.preload = 'auto';
        v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); };
        v.onseeked = () => done(draw(v, v.videoWidth, v.videoHeight));
        v.onerror = () => done(null);
        v.src = url;
      } else {
        done(null);
      }
    } catch {
      done(null);
    }
  });
}

const isConnected = (u: ApprovedUser) => u.connectionStatus === 'connected';

export const BroadcastModal: React.FC<BroadcastModalProps> = ({
  isOpen,
  onClose,
  approvedUsers,
  activeSessionsCount,
  onSendBroadcast,
  preset = null
}) => {
  const [message, setMessage] = useState('');
  const [targetType, setTargetType] = useState<BroadcastTarget>('connected');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [driverQuery, setDriverQuery] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [progress, setProgress] = useState<BroadcastProgress | null>(null);
  const [sendResult, setSendResult] = useState<SendResult | null>(null);
  const [copied, setCopied] = useState(false);
  // הודעה בפרטי, או סטטוס בוואטסאפ של הבוט (מוצג לכל אנשי הקשר, כמו בטלפון)
  const [asStatus, setAsStatus] = useState(false);
  const [statusColor, setStatusColor] = useState(STATUS_COLORS[0]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [appInfo, setAppInfo] = useState<AppVersionInfo | null>(null);
  useEffect(() => {
    if (!isOpen || appInfo) return;
    fetch('/app-version.json', { cache: 'no-store' }).then((r) => r.json()).then(setAppInfo).catch(() => {});
  }, [isOpen]);

  // נפתח מכפתור "קישור לאפליקציה": ההודעה מוכנה ונשלחת לכל הנהגים המאושרים
  useEffect(() => {
    if (isOpen && preset === 'app') {
      setMessage(appLinkMessage());
      setTargetType('all');
      setSendResult(null);
    }
  }, [isOpen, preset]);

  // ניקוי כתובות התצוגה של הקבצים
  const attachmentsRef = useRef<Attachment[]>([]);
  attachmentsRef.current = attachments;
  useEffect(() => () => {
    attachmentsRef.current.forEach((a) => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
  }, []);

  const drivers = useMemo(
    () => [...approvedUsers].sort((a, b) => Number(isConnected(b)) - Number(isConnected(a)) || (a.name || '').localeCompare(b.name || '', 'he')),
    [approvedUsers]
  );
  const shownDrivers = useMemo(() => {
    const q = driverQuery.trim().replace(/[-\s]/g, '');
    if (!q) return drivers;
    return drivers.filter((u) => (u.name || '').includes(driverQuery.trim()) || u.phone.includes(q) || u.phone.replace(/^972/, '0').includes(q));
  }, [drivers, driverQuery]);

  // חישוב כמות נמענים צפויה
  const recipientCount = useMemo(() => {
    if (targetType === 'selected') return selected.size;
    if (targetType === 'connected') return activeSessionsCount;
    return approvedUsers.length;
  }, [targetType, activeSessionsCount, approvedUsers, selected]);

  if (!isOpen) return null;

  const uploading = attachments.some((a) => !a.media && !a.error);
  const readyMedia = attachments.filter((a) => a.media);
  const hasContent = Boolean(message.trim()) || readyMedia.length > 0;
  // סטטוס: רק תמונות, סרטונים והקלטות
  const statusBlocked = asStatus && attachments.some((a) => a.media && a.media.kind === 'document');
  const canSend = hasContent && !uploading && !isSending && (asStatus || recipientCount > 0) && !attachments.some((a) => a.error) && !statusBlocked;

  const updateAttachment = (key: string, patch: Partial<Attachment>) =>
    setAttachments((list) => list.map((a) => (a.key === key ? { ...a, ...patch } : a)));

  const addFiles = (files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX_ATTACHMENTS - attachments.length;
    const picked = Array.from(files).slice(0, Math.max(0, room));
    const fresh: Attachment[] = picked.map((file) => {
      const kind = broadcastKindOf(file);
      const previewUrl = kind === 'image' || kind === 'video' ? URL.createObjectURL(file) : null;
      return {
        key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
        file,
        kind,
        previewUrl,
        thumb: null,
        progress: 0,
        media: null,
        error: file.size > BROADCAST_MAX_FILE ? 'גדול מ-64MB' : null,
      };
    });
    setAttachments((list) => [...list, ...fresh]);
    setSendResult(null);
    for (const a of fresh) {
      if (a.error) continue;
      if (a.previewUrl) makeThumb(a.previewUrl, a.kind).then((thumb) => thumb && updateAttachment(a.key, { thumb }));
      uploadBroadcastFile(a.file, (p) => updateAttachment(a.key, { progress: p }))
        .then((media) => updateAttachment(a.key, { media, progress: 1 }))
        .catch((err) => updateAttachment(a.key, { error: err?.message || 'ההעלאה נכשלה' }));
    }
  };

  const removeAttachment = (key: string) =>
    setAttachments((list) => {
      const a = list.find((x) => x.key === key);
      if (a?.previewUrl) URL.revokeObjectURL(a.previewUrl);
      return list.filter((x) => x.key !== key);
    });

  const toggleDriver = (phone: string) =>
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(phone)) next.delete(phone);
      else next.add(phone);
      return next;
    });
  const selectMany = (list: ApprovedUser[]) => setSelected((cur) => new Set([...cur, ...list.map((u) => u.phone)]));

  // הוספת תגי עיצוב של וואטסאפ לטקסט
  const insertFormatting = (prefix: string, suffix: string = prefix) => {
    setMessage(prev => {
      const textarea = document.getElementById('broadcast-textarea') as HTMLTextAreaElement | null;
      if (!textarea) return prev + `${prefix}טקסט${suffix}`;

      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selectedText = prev.substring(start, end) || 'טקסט';
      const before = prev.substring(0, start);
      const after = prev.substring(end);

      const nextText = `${before}${prefix}${selectedText}${suffix}${after}`;
      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(start + prefix.length, start + prefix.length + selectedText.length);
      }, 50);
      return nextText;
    });
  };

  const handleSend = async () => {
    if (!canSend) return;
    setIsSending(true);
    setSendResult(null);
    setProgress(null);
    const extra: BroadcastExtra = {
      phones: targetType === 'selected' ? [...selected] : undefined,
      mediaIds: readyMedia.map((a) => a.media!.id),
      thumbs: Object.fromEntries(readyMedia.filter((a) => a.thumb).map((a) => [a.media!.id, a.thumb!.replace(/^data:image\/jpeg;base64,/, '')])),
      ...(asStatus ? { asStatus: true, color: statusColor } : {}),
    };
    try {
      const res = await onSendBroadcast(message, targetType, extra, setProgress);
      setSendResult(res);
    } catch (err: any) {
      setSendResult({
        ok: false,
        error: err?.message || 'שגיאה בלתי צפויה בשליחת התפוצה'
      });
    } finally {
      setIsSending(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(message);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // רינדור של עיצוב וואטסאפ (מודגש, נטוי, קו חוצה, מונוספייס)
  const renderWhatsAppFormattedText = (raw: string) => {
    if (!raw) return <span className="text-slate-500 italic">הקלד הודעה כדי לראות תצוגה מקדימה...</span>;

    const lines = raw.split('\n');
    return lines.map((line, lineIdx) => {
      // 1. החלפת *מודגש*
      let parts: React.ReactNode[] = [line];

      // פונקציית עזר להחלפת סימונים
      const formatString = (textStr: string): React.ReactNode[] => {
        // מודגש: *text*
        const boldRegex = /\*([^*\n]+)\*/g;
        const italicRegex = /_([^_\n]+)_/g;
        const strikeRegex = /~([^~\n]+)~/g;
        const codeRegex = /```([^`\n]+)```/g;

        const rendered: (string | React.ReactElement)[] = [];
        let lastIdx = 0;
        
        // נשתמש בהחלפה פשוטה ומהירה של פורמט וואטסאפ
        // קודם מנטרלים HTML, ורק אז מוסיפים את העיצוב של וואטסאפ
        const safe = textStr.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const formatted = safe
          .replace(codeRegex, '<code class="bg-[#18222d] text-emerald-400 px-1 py-0.5 rounded font-mono text-[11px]">$1</code>')
          .replace(boldRegex, '<strong class="font-bold text-white">$1</strong>')
          .replace(italicRegex, '<em class="italic text-slate-200">$1</em>')
          .replace(strikeRegex, '<del class="line-through text-slate-400">$1</del>');

        return [<span key={lineIdx} dangerouslySetInnerHTML={{ __html: formatted }} />];
      };

      return (
        <div key={lineIdx} className="min-h-[1.25rem] break-words">
          {formatString(line)}
        </div>
      );
    });
  };

  const nowTime = new Intl.DateTimeFormat('he-IL', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jerusalem'
  }).format(new Date());

  // בתצוגה המקדימה: הקובץ הראשון שתומך בכיתוב מקבל את הטקסט, כמו בשליחה עצמה
  const captionIndex = attachments.findIndex((a) => a.kind !== 'audio');
  const textSeparate = Boolean(message.trim()) && captionIndex !== 0;

  const targetButton = (type: BroadcastTarget, icon: React.ReactNode, label: string) => (
    <button
      type="button"
      onClick={() => setTargetType(type)}
      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 border ${
        targetType === type
          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 shadow-sm'
          : 'bg-[#182333] text-slate-400 border-slate-700/50 hover:text-slate-200'
      }`}
    >
      {icon}
      {label}
    </button>
  );

  const bubble = (key: React.Key, content: React.ReactNode) => (
    <div key={key} className="relative self-start max-w-[92%] bg-[#005c4b] text-white rounded-2xl rounded-tr-none px-2.5 py-2 shadow-md border border-emerald-600/30 text-xs sm:text-sm leading-relaxed">
      {content}
      <div className="flex items-center justify-end gap-1 mt-1 text-[10px] text-emerald-200/80 font-mono">
        <span>{nowTime}</span>
        <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
      </div>
    </div>
  );

  const textBlock = (
    <div className="whitespace-pre-wrap leading-relaxed select-text font-sans px-1">
      {renderWhatsAppFormattedText(message)}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-sm animate-fade-in"
      dir="rtl"
      onClick={isSending ? undefined : onClose}
    >
      <div
        className="bg-[#0e1622] border border-[#23354d] w-full max-w-4xl rounded-2xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >

        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-[#1c2a3d] flex items-center justify-between bg-[#121c2b]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500/20 to-teal-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shadow-inner">
              <Megaphone className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                הודעת תפוצה לנהגים
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  וואטסאפ ישיר
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                טקסט, תמונות וסרטונים מהבוט הראשי, לכל הנהגים או רק למי שתבחר
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isSending}
            className="w-8 h-8 rounded-lg bg-[#182333] hover:bg-[#202f45] border border-slate-700/50 flex items-center justify-center text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1 custom-scrollbar">

          {/* הודעה בפרטי או סטטוס */}
          <div className="bg-[#131d2b] border border-[#213247] rounded-xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-300">איך לשלוח:</span>
              <div className="flex flex-wrap items-center gap-2">
                {([[false, '💬 הודעה בפרטי'], [true, '⭕ סטטוס בוואטסאפ']] as const).map(([value, label]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setAsStatus(value)}
                    disabled={isSending}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      asStatus === value
                        ? 'bg-emerald-500/20 text-emerald-200 border-emerald-500/50'
                        : 'bg-[#182333] text-slate-300 border-slate-700/50 hover:bg-[#202f45]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {asStatus && (
              <div className="border-t border-[#213247] pt-3 space-y-2 text-xs text-slate-400">
                <p>
                  הסטטוס עולה בוואטסאפ של הבוט ומוצג <b className="text-slate-200">לכל אנשי הקשר של הבוט</b>, כמו בטלפון (וגם בטלפון של הבוט עצמו). הוא נעלם אחרי 24 שעות.
                  כל תמונה או סרטון הם סטטוס נפרד, והטקסט מופיע ככיתוב של הראשון. בסרטון ובתמונה וואטסאפ תמיד מציג את הכיתוב בתחתית - טקסט באמצע המסך יש רק בסטטוס טקסט.
                </p>
                {!attachments.length && (
                  <div className="flex items-center gap-2">
                    <span>צבע רקע לסטטוס טקסט:</span>
                    {STATUS_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setStatusColor(c)}
                        aria-label={`צבע ${c}`}
                        className={`w-6 h-6 rounded-full border-2 cursor-pointer ${statusColor === c ? 'border-white' : 'border-transparent'}`}
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </div>
                )}
                {statusBlocked && <p className="text-rose-300">לסטטוס אפשר לצרף רק תמונות, סרטונים והקלטות. הסר את הקבצים האחרים.</p>}
                <StatusViewsPanel refreshKey={sendResult?.ok ? 1 : 0} />
              </div>
            )}
          </div>

          {/* Target Audience Selector - לא בסטטוס: סטטוס מוצג לכל אנשי הקשר */}
          {!asStatus && (
          <div className="bg-[#131d2b] border border-[#213247] rounded-xl p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-300 flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-400" />
                {asStatus ? 'מי יראה את הסטטוס:' : 'למי לשלוח:'}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {targetButton('connected', <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />, `מחוברים כעת (${activeSessionsCount})`)}
                {targetButton('all', <Users className="w-3.5 h-3.5 text-blue-400" />, `כל המאושרים (${approvedUsers.length})`)}
                {targetButton('selected', <UserCheck className="w-3.5 h-3.5 text-amber-400" />, `בחירת נהגים${selected.size ? ` (${selected.size})` : ''}`)}
              </div>
            </div>

            {targetType === 'selected' && (
              <div className="border-t border-[#213247] pt-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute right-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={driverQuery}
                      onChange={(e) => setDriverQuery(e.target.value)}
                      placeholder="חיפוש לפי שם או טלפון"
                      className="w-full bg-[#0e1622] border border-[#213247] rounded-lg py-1.5 pr-8 pl-2 text-xs text-slate-200 placeholder-slate-500"
                    />
                  </div>
                  <button type="button" onClick={() => selectMany(shownDrivers)} className="px-2.5 py-1.5 rounded-lg text-[11px] bg-[#182333] border border-slate-700/50 text-slate-300 hover:text-white cursor-pointer">
                    סמן {driverQuery ? 'את המוצגים' : 'הכל'}
                  </button>
                  <button type="button" onClick={() => selectMany(drivers.filter(isConnected))} className="px-2.5 py-1.5 rounded-lg text-[11px] bg-[#182333] border border-slate-700/50 text-slate-300 hover:text-white cursor-pointer">
                    + כל המחוברים
                  </button>
                  <button type="button" onClick={() => setSelected(new Set())} className="px-2.5 py-1.5 rounded-lg text-[11px] bg-[#182333] border border-slate-700/50 text-rose-300 hover:text-rose-200 cursor-pointer">
                    נקה בחירה
                  </button>
                </div>
                <div className="max-h-56 overflow-y-auto custom-scrollbar grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {shownDrivers.map((u) => {
                    const on = selected.has(u.phone);
                    return (
                      <label
                        key={u.phone}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                          on ? 'bg-emerald-500/10 border-emerald-500/40 text-white' : 'bg-[#0e1622] border-[#1c2a3d] text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        <input type="checkbox" checked={on} onChange={() => toggleDriver(u.phone)} className="accent-emerald-500" />
                        <span className={`w-2 h-2 rounded-full shrink-0 ${isConnected(u) ? 'bg-emerald-400' : 'bg-slate-600'}`} title={isConnected(u) ? 'מחובר' : 'לא מחובר'} />
                        <span className="truncate flex-1">{u.name || 'נהג'}</span>
                        <span className="text-[10px] text-slate-500 font-mono" dir="ltr">{u.phone.replace(/^972/, '0')}</span>
                      </label>
                    );
                  })}
                  {!shownDrivers.length && <div className="text-xs text-slate-500 p-2">לא נמצאו נהגים</div>}
                </div>
              </div>
            )}
          </div>
          )}

          {/* Quick Presets */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-slate-400 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                תבניות מהירות להדבקה בלחיצה:
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {PRESET_TEMPLATES.map((tmpl, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setMessage((tmpl as any).appUpdate ? appUpdateMessage(appInfo) : tmpl.text)}
                  className="p-2.5 rounded-xl bg-[#131d2b] hover:bg-[#182436] border border-[#213247] hover:border-amber-500/40 text-right transition-all cursor-pointer text-xs group"
                >
                  <div className="font-semibold text-slate-200 group-hover:text-amber-300 truncate">
                    {tmpl.title}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate mt-0.5">
                    הדבק תבנית מוכנה
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Two-Column Editor & WhatsApp Live Preview */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

            {/* Input Textarea with Formatting Toolbar + attachments */}
            <div className="flex flex-col space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                <span className="flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                  עריכת הודעה:
                </span>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => insertFormatting('*')} className="p-1.5 rounded bg-[#182333] hover:bg-[#202f45] border border-slate-700/50 text-slate-300 hover:text-white transition-colors cursor-pointer" title="מודגש (*טקסט*)">
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => insertFormatting('_')} className="p-1.5 rounded bg-[#182333] hover:bg-[#202f45] border border-slate-700/50 text-slate-300 hover:text-white transition-colors cursor-pointer" title="נטוי (_טקסט_)">
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => insertFormatting('~')} className="p-1.5 rounded bg-[#182333] hover:bg-[#202f45] border border-slate-700/50 text-slate-300 hover:text-white transition-colors cursor-pointer" title="קו חוצה (~טקסט~)">
                    <Strikethrough className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={() => insertFormatting('```')} className="p-1.5 rounded bg-[#182333] hover:bg-[#202f45] border border-slate-700/50 text-slate-300 hover:text-white transition-colors cursor-pointer" title="מונוספייס (```טקסט```)">
                    <Code className="w-3.5 h-3.5" />
                  </button>
                  <button type="button" onClick={handleCopy} className="p-1.5 rounded bg-[#182333] hover:bg-[#202f45] border border-slate-700/50 text-slate-300 hover:text-white transition-colors cursor-pointer" title="העתק טקסט">
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <textarea
                id="broadcast-textarea"
                rows={8}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={"הקלד או הדבק כאן את תוכן ההודעה...\nעם תמונה או סרטון, הטקסט יופיע ככיתוב שלהם.\nתומך בעיצוב וואטסאפ: *מודגש* _נטוי_ ~קו חוצה~"}
                className="w-full bg-[#131d2b] border border-[#213247] focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/30 rounded-xl p-3 text-slate-200 placeholder-slate-500 text-xs sm:text-sm font-sans resize-none transition-colors leading-relaxed"
              />

              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>{message.length} תווים · {message.split('\n').filter(Boolean).length} שורות</span>
                {message && (
                  <button type="button" onClick={() => setMessage('')} className="text-rose-400 hover:underline cursor-pointer">
                    נקה טקסט
                  </button>
                )}
              </div>

              {/* קבצים מצורפים */}
              <div className="bg-[#131d2b] border border-[#213247] rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5 text-emerald-400" />
                    תמונות, סרטונים וקבצים ({attachments.length}/{MAX_ATTACHMENTS})
                  </span>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={attachments.length >= MAX_ATTACHMENTS || isSending}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/25 disabled:opacity-40 cursor-pointer"
                  >
                    + צרף
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.txt,.zip"
                    className="hidden"
                    onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
                  />
                </div>
                {attachments.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    תמונה נשלחת כתמונה וסרטון כסרטון (לא כקובץ). עד 64MB לקובץ. לסרטון, MP4 הכי בטוח.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {attachments.map((a) => (
                      <div key={a.key} className="flex items-center gap-2 bg-[#0e1622] border border-[#1c2a3d] rounded-lg p-1.5">
                        <div className="w-10 h-10 rounded-md bg-[#182333] overflow-hidden flex items-center justify-center shrink-0">
                          {a.thumb || (a.kind === 'image' && a.previewUrl)
                            ? <img src={a.thumb || a.previewUrl!} alt="" className="w-full h-full object-cover" />
                            : <KindIcon kind={a.kind} className="w-5 h-5 text-slate-400" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-xs text-slate-200 truncate" dir="auto">{a.file.name}</div>
                          <div className="text-[10px] text-slate-500 flex items-center gap-1.5">
                            <span>{KIND_LABEL[a.kind]} · {formatSize(a.file.size)}</span>
                            {a.error
                              ? <span className="text-rose-400">· {a.error}</span>
                              : a.media
                                ? <span className="text-emerald-400">· מוכן</span>
                                : <span className="text-amber-300">· מעלה {Math.round(a.progress * 100)}%</span>}
                          </div>
                          {!a.media && !a.error && (
                            <div className="h-1 mt-1 rounded bg-[#182333] overflow-hidden">
                              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${Math.round(a.progress * 100)}%` }} />
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeAttachment(a.key)}
                          disabled={isSending}
                          className="p-1.5 rounded text-slate-500 hover:text-rose-400 cursor-pointer"
                          title="הסר"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Live WhatsApp Chat Mockup */}
            <div className="flex flex-col space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                <span className="flex items-center gap-1.5 text-emerald-400">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  תצוגה מקדימה בוואטסאפ:
                </span>
                <span className="text-[11px] text-slate-400">איך הנהג יראה את זה</span>
              </div>

              <div className="flex-1 min-h-[220px] rounded-xl bg-[#0b141a] border border-[#1b2b3b] p-4 flex flex-col justify-end gap-2 shadow-inner relative overflow-hidden">
                <div
                  className="absolute inset-0 opacity-[0.04] pointer-events-none"
                  style={{
                    backgroundImage: `radial-gradient(#22c55e 1px, transparent 1px)`,
                    backgroundSize: '16px 16px'
                  }}
                />

                {(textSeparate || attachments.length === 0) && bubble('text', textBlock)}
                {attachments.map((a, i) => bubble(a.key, (
                  <>
                    {a.kind === 'image' && a.previewUrl && <img src={a.previewUrl} alt="" className="rounded-lg max-h-52 w-full object-cover mb-1" />}
                    {a.kind === 'video' && a.previewUrl && <video src={a.previewUrl} controls muted className="rounded-lg max-h-52 w-full bg-black mb-1" />}
                    {(a.kind === 'audio' || a.kind === 'document') && (
                      <div className="flex items-center gap-2 bg-[#025144] rounded-lg p-2 mb-1">
                        <KindIcon kind={a.kind} className="w-5 h-5 text-emerald-200" />
                        <span className="text-xs truncate" dir="auto">{a.file.name}</span>
                      </div>
                    )}
                    {i === 0 && captionIndex === 0 && message.trim() && textBlock}
                  </>
                )))}
              </div>
            </div>
          </div>

          {/* Send progress / status */}
          {isSending && progress && progress.total > 0 && (
            <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-950/30 text-xs text-emerald-200 space-y-2">
              <div>משדר... נשלח ל-{progress.sentCount} מתוך {progress.total}{progress.failedCount ? ` · ${progress.failedCount} נכשלו` : ''}</div>
              <div className="h-1.5 rounded bg-[#182333] overflow-hidden">
                <div className="h-full bg-emerald-500 transition-all" style={{ width: `${Math.round(((progress.sentCount + progress.failedCount) / progress.total) * 100)}%` }} />
              </div>
            </div>
          )}
          {sendResult && (
            <div className={`p-3.5 rounded-xl border flex items-center gap-3 text-xs ${
              sendResult.ok
                ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                : 'bg-rose-950/40 border-rose-500/40 text-rose-300'
            }`}>
              {sendResult.ok ? (
                <Check className="w-5 h-5 text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
              )}
              <div className="flex-1">
                {sendResult.ok ? (
                  <div className="font-semibold">
                    🎉 {asStatus ? `הסטטוס הועלה ומוצג ל-${sendResult.sentCount ?? 0} אנשי קשר` : `ההודעה נשלחה ל-${sendResult.sentCount ?? 0} נהגים`}
                    {sendResult.failedCount ? ` (${sendResult.failedCount} נכשלו)` : ''}
                  </div>
                ) : (
                  <div>
                    <span className="font-bold">שגיאה בשידור:</span> {sendResult.error}
                  </div>
                )}
              </div>
            </div>
          )}

        </div>

        {/* Footer Actions */}
        <div className="p-4 sm:p-5 border-t border-[#1c2a3d] bg-[#121c2b] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-400 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <span>
              {uploading
                ? 'מחכה שהקבצים יסיימו לעלות...'
                : asStatus
                  ? <>הסטטוס יוצג לכל אנשי הקשר של הבוט{readyMedia.length ? `, עם ${readyMedia.length} קבצים` : ''}.</>
                : targetType === 'selected' && !selected.size
                  ? 'בחר לפחות נהג אחד'
                  : <>{asStatus ? 'הסטטוס יוצג ל-' : 'ההודעה תישלח ל-'}<strong>{recipientCount}</strong> נהגים{readyMedia.length ? `, עם ${readyMedia.length} קבצים` : ''}.</>}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSending}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#182333] hover:bg-[#202f45] border border-slate-700/50 text-slate-300 transition-colors cursor-pointer"
            >
              סגור
            </button>
            <button
              type="button"
              onClick={handleSend}
              disabled={!canSend}
              className={`px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all shadow-lg ${
                !canSend
                  ? 'bg-slate-800 text-slate-500 border border-slate-700/40 cursor-not-allowed'
                  : 'bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-black border border-emerald-400/50 shadow-emerald-500/20 cursor-pointer active:scale-95'
              }`}
            >
              {isSending ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>{asStatus ? 'מעלה סטטוס...' : 'משדר לנהגים...'}</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>{asStatus ? 'העלה סטטוס' : `שלח עכשיו ל-${recipientCount} נהגים`}</span>
                </>
              )}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};

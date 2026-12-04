import { StatusPayload, LogItem, ConnectionConfig, ErrorReport, AnalyticsSummary, ApprovedUser } from '../types.ts';
import { getMockStatus, getMockLogs, applyMockCommand, getMockAnalytics } from './mockData.ts';

const TOKEN_KEY = 'rides_dash_token';
const CONFIG_KEY = 'rides_dash_config';

const defaultConfig: ConnectionConfig = {
  baseUrl: '', // empty means same-origin /api or Netlify proxy
  useProxy: false,
  useDemoMode: false,
  pollIntervalMs: 2500,
};

export function loadConfig(): ConnectionConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) {
      return { ...defaultConfig, ...JSON.parse(raw), useDemoMode: false };
    }
  } catch {
    // fallback
  }
  return defaultConfig;
}

export function saveConfig(cfg: Partial<ConnectionConfig>) {
  const current = loadConfig();
  const updated = { ...current, ...cfg };
  updated.useDemoMode = false;
  localStorage.setItem(CONFIG_KEY, JSON.stringify(updated));
  return updated;
}

export function getStoredToken(): string {
  return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || '';
}

export function setStoredToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearStoredToken() {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
}

function resolveEndpoint(path: string): string {
  const cfg = loadConfig();
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (!cfg.baseUrl || cfg.baseUrl.trim() === '') {
    return cleanPath;
  }
  const base = cfg.baseUrl.replace(/\/+$/, '');
  // תמיכה מלאה ב-Vercel וב-Netlify: אם האתר רץ ב-HTTPS וכתובת השרת היא http:// (למשל IP ישיר),
  // הדפדפן יחסום את הבקשה ב-Mixed Content. לכן נפנה אוטומטית דרך הפרוקסי היחסי של השרת
  if (typeof window !== 'undefined' && window.location.protocol === 'https:' && base.startsWith('http://')) {
    return cleanPath;
  }
  return `${base}${cleanPath}`;
}

export async function checkServerPing(customUrl?: string): Promise<{ ok: boolean; latencyMs: number; error?: string; isMixedContent?: boolean }> {
  const url = customUrl !== undefined ? customUrl : loadConfig().baseUrl;
  const start = performance.now();

  // Mixed content check (if current page is HTTPS and target is HTTP)
  if (typeof window !== 'undefined' && window.location.protocol === 'https:' && url.startsWith('http://')) {
    return {
      ok: false,
      latencyMs: 0,
      isMixedContent: true,
      error: 'דפדפנים חוסמים פניות HTTP מדף שנטען ב-HTTPS (Mixed Content). השתמש בפרוקסי של Netlify או הוסף SSL לשרת הבוט.',
    };
  }

  try {
    const cleanBase = url ? url.replace(/\/+$/, '') : '';
    const target = cleanBase ? `${cleanBase}/api/status` : '/api/status';

    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 6000);

    const res = await fetch(target, {
      method: 'GET',
      headers: { Authorization: `Bearer ${getStoredToken() || 'ping'}` },
      signal: ctrl.signal,
    });
    clearTimeout(timeout);

    const latencyMs = Math.round(performance.now() - start);
    // Even if 401 Unauthorized, the server is reachable and alive!
    if (res.status === 401 || res.ok) {
      return { ok: true, latencyMs };
    }
    return { ok: false, latencyMs, error: `קוד שגיאה: ${res.status} ${res.statusText}` };
  } catch (err: any) {
    const latencyMs = Math.round(performance.now() - start);
    return {
      ok: false,
      latencyMs,
      error: err.name === 'AbortError' ? 'פסק זמן (Timeout) - השרת לא ענה תוך 6 שניות' : (err.message || 'שגיאת רשת / השרת לא זמין'),
    };
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    // handled in higher functions
    throw new Error('In demo mode');
  }

  const endpoint = resolveEndpoint(path);
  const token = getStoredToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const res = await fetch(endpoint, {
      ...options,
      headers,
    });

    const data = await res.json().catch(() => ({}));

    if (res.status === 401) {
      clearStoredToken();
      throw new Error(data.error || 'נדרשת התחברות - סיסמה לא תקינה או תוקף הפג');
    }

    if (!res.ok) {
      throw new Error(data.error || data.message || `שגיאת שרת (${res.status})`);
    }

    return data as T;
  } catch (err: any) {
    if (typeof window !== 'undefined' && window.location.protocol === 'https:' && endpoint.startsWith('http://')) {
      throw new Error('חסימת Mixed Content: דפדפנים חוסמים קריאות ל-HTTP מתוך אתר HTTPS. השתמש בפרוקסי של Netlify או הפעל SSL.');
    }
    throw err;
  }
}

export async function login(password: string): Promise<{ ok: boolean; token: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    const fakeToken = 'demo-token-' + Date.now();
    setStoredToken(fakeToken);
    return { ok: true, token: fakeToken };
  }

  const res = await request<{ ok: boolean; token: string }>('/api/login', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });

  if (res.token) {
    setStoredToken(res.token);
  }
  return res;
}

const LAST_COMMAND_KEY = 'rides_active_command';

export function normalizeStatusPayload(raw: any): StatusPayload {
  if (!raw || typeof raw !== 'object') {
    throw new Error('תגובה לא תקינה מהשרת');
  }

  // Detect WhatsApp connection from either nested or top-level fields
  const isWaConnected = Boolean(
    raw.wa?.connected ?? raw.whatsappConnected ?? (raw.waStatus === 'connected')
  );

  const ramUsageMB = Number(raw.ramUsageMB ?? raw.server?.ramUsageMB ?? 64);
  const ramTotalMB = Number(raw.totalRamMB ?? raw.server?.ramTotalMB ?? 5904);
  const ramPercentage = Number(
    raw.ramPercentage ?? raw.server?.ramPercentage ?? Math.round((ramUsageMB / (ramTotalMB || 1)) * 100)
  );
  const cpuLoad = String(raw.cpuLoad ?? raw.server?.cpuLoad ?? '0.15');
  const uptime = Number(raw.uptime ?? raw.server?.uptime ?? 0);

  // Search state
  const lastSavedCmd = localStorage.getItem(LAST_COMMAND_KEY) || '';
  const isCmdActive = lastSavedCmd && lastSavedCmd !== 'תפוס' && !lastSavedCmd.includes('עצור');

  const search = raw.search || {
    active: raw.searchActive !== undefined ? Boolean(raw.searchActive) : isCmdActive,
    mode: raw.searchMode ?? (lastSavedCmd.includes('פנימי') ? 'internal' : lastSavedCmd.includes('ל') ? 'route' : 'from'),
    origin: raw.searchOrigin ?? 'בית שמש',
    destination: raw.searchDestination ?? null,
    displayText: raw.searchDisplayText || (isCmdActive ? lastSavedCmd : 'אין חיפוש פעיל (הבוט במצב שינה)'),
    describe: raw.searchDescribe || (isCmdActive ? `חיפוש מוגדר: ${lastSavedCmd}` : 'אין חיפוש פעיל כעת'),
  };

  const stats = raw.stats || {
    scanned: raw.scanned ?? 0,
    sent: raw.sent ?? 0,
    rejected: raw.rejected ?? 0,
    duplicates: raw.duplicates ?? 0,
    commands: raw.commands ?? 0,
    groups: raw.groups ?? 14,
    dedupeSize: raw.dedupeSize ?? 0,
  };

  return {
    ok: true,
    apiVersion: raw.apiVersion ?? 2,
    wa: {
      connected: isWaConnected,
      registered: Boolean(raw.wa?.registered ?? isWaConnected),
      state: raw.wa?.state ?? null,
      pairingCode: raw.wa?.pairingCode ?? raw.pairingCode ?? null,
      lastDisconnectReason: raw.wa?.lastDisconnectReason ?? '',
    },
    search,
    server: {
      cpuLoad,
      loadAvg: raw.server?.loadAvg || [cpuLoad, '0.10', '0.05'],
      ramUsageMB,
      ramPercentage,
      ramUsedMB: raw.server?.ramUsedMB ?? ramUsageMB,
      ramTotalMB,
      uptime,
      pm2: raw.server?.pm2 || 'wa-bot',
      node: raw.server?.node || 'Node',
      // בלי זה הלוח הציג "1 ליבות" ואחוז עומס כפול בשרת עם 2 ליבות
      cores: Number(raw.server?.cores ?? raw.cores) || undefined,
    },
    stats,
    settings: raw.settings || {
      dedupeMinutes: 5,
      defaultCity: 'בית שמש',
      strictDirection: true,
      debugFilter: true,
    },
    ramUsageMB,
    ramPercentage,
    cpuLoad,
    uptime,
  };
}

export async function fetchStatus(phone?: string): Promise<StatusPayload> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return getMockStatus();
  }
  const url = phone ? `/api/status?phone=${encodeURIComponent(phone)}` : '/api/status';
  const raw = await request<any>(url);
  return normalizeStatusPayload(raw);
}

export async function fetchLogs(type: string = 'all', limit: number = 80, phone?: string): Promise<{ ok: boolean; logs: LogItem[] }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return { ok: true, logs: getMockLogs(type) };
  }
  try {
    let url = `/api/logs?type=${encodeURIComponent(type)}&limit=${limit}`;
    if (phone) {
      url += `&phone=${encodeURIComponent(phone)}`;
    }
    const data = await request<any>(url);
    const rawList = Array.isArray(data) ? data : Array.isArray(data?.logs) ? data.logs : [];
    
    // הנרמול מונע שגיאות Invalid Date ומבטיח ערכי זמן תקינים תמיד
    const normalizedLogs: LogItem[] = rawList.map((item: any) => {
      let tVal = item.t || item.timestamp;
      if (!tVal && item.date) {
        const parsed = Date.parse(item.date);
        if (!isNaN(parsed)) tVal = parsed;
      }
      if (!tVal) tVal = Date.now();
      return {
        ...item,
        t: tVal,
        timestamp: tVal,
        time: item.time || new Date(tVal).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      };
    });

    return { ok: true, logs: normalizedLogs };
  } catch {
    return { ok: true, logs: [] };
  }
}

// full=false: רשימה קלה לרענון השוטף. full=true: כל הפרטים + מצב המערכת (כשיומן הבאגים פתוח)
export async function fetchErrors(full = false): Promise<{ ok: boolean; errors: ErrorReport[]; system?: Record<string, any> }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return { ok: true, errors: [] };
  }
  try {
    const res = await request<any>(full ? '/api/errors' : '/api/errors?summary=1');
    const rawList = Array.isArray(res?.errors) ? res.errors : [];
    return { ok: true, errors: rawList, system: res?.system };
  } catch {
    return { ok: true, errors: [] };
  }
}

// שגיאה בדפדפן (קריסת מסך / שגיאת JS) נשלחת ליומן הבאגים בשרת, עם הדף והדפדפן. לא יותר מ-5 בדקה
let clientErrorsSent: number[] = [];
const clientErrorSeen = new Set<string>();
export function reportClientError(kind: string, message: string, stack?: string, source?: string, line?: number | string) {
  try {
    const now = Date.now();
    clientErrorsSent = clientErrorsSent.filter((t) => now - t < 60000);
    const key = `${kind}|${message}`;
    if (clientErrorsSent.length >= 5 || clientErrorSeen.has(key)) return;
    clientErrorSeen.add(key);
    clientErrorsSent.push(now);
    const token = getStoredToken();
    fetch(resolveEndpoint('/api/errors/client'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({
        kind,
        message: String(message || '').slice(0, 300),
        stack: String(stack || '').slice(0, 3000),
        source: source || '',
        line: line ?? '',
        page: window.location.pathname + window.location.hash,
        screen: `${window.innerWidth}x${window.innerHeight}`,
        version: document.querySelector('meta[name="version"]')?.getAttribute('content') || '',
      }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // דיווח על שגיאה לעולם לא מפיל את האתר
  }
}

export async function clearErrors(): Promise<boolean> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return true;
  try {
    await request<any>('/api/errors/clear', { method: 'POST' });
    return true;
  } catch {
    return false;
  }
}

export async function sendSearchCommand(command: string, phone?: string): Promise<{ ok: boolean; message: string; search?: any }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return applyMockCommand(command);
  }

  // Remember active command locally so UI updates instantaneously
  localStorage.setItem(LAST_COMMAND_KEY, command);

  const res = await request<any>('/api/search', {
    method: 'POST',
    body: JSON.stringify({ command, phone }),
  });

  return {
    ok: Boolean(res.ok ?? res.success ?? true),
    message: res.message || `פקודה "${command}" נשלחה בהצלחה`,
    search: res.search,
  };
}

export async function stopSearch(phone?: string): Promise<{ ok: boolean; message: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return applyMockCommand('תפוס');
  }

  localStorage.setItem(LAST_COMMAND_KEY, 'תפוס');

  const res = await request<any>('/api/search/stop', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  });

  return {
    ok: Boolean(res.ok ?? res.success ?? true),
    message: res.message || 'החיפוש הופסק בהצלחה (תפוס)',
  };
}

export async function restartBot(): Promise<{ success: boolean; message?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return { success: true, message: 'מצב הדגמה: פקודת restart נשלחה בהצלחה' };
  }
  const res = await request<any>('/api/bot/restart', {
    method: 'POST',
  });
  return {
    success: Boolean(res.success ?? res.ok ?? true),
    message: res.message || 'הבוט הופעל מחדש',
  };
}

export async function syncFromGitHubApi(): Promise<{ ok: boolean; message: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return { ok: true, message: 'מצב הדגמה: פקודת סנכרון מ-GitHub נשלחה בהצלחה' };
  }
  const res = await request<any>('/api/deploy/webhook', {
    method: 'POST',
  });
  return {
    ok: Boolean(res.ok ?? res.success ?? true),
    message: res.message || 'הסנכרון מ-GitHub החל בהצלחה',
  };
}

export async function stopBot(): Promise<{ success: boolean; message?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return { success: true, message: 'מצב הדגמה: פקודת stop נשלחה בהצלחה' };
  }
  const res = await request<any>('/api/bot/stop', {
    method: 'POST',
  });
  return {
    success: Boolean(res.success ?? res.ok ?? true),
    message: res.message || 'הבוט נעצר',
  };
}

// ==========================================
// User Management & Pairing API
// ==========================================
export async function fetchUsersList(): Promise<any> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return {
      ok: true,
      adminPhone: '972515157166',
      cooldownHours: 24,
      approvedUsers: [
        { phone: '972515157166', name: 'מנהל ראשי', role: 'admin', addedAt: new Date().toISOString() },
        { phone: '972501234567', name: 'נהג לדוגמה', role: 'driver', addedAt: new Date().toISOString() },
      ],
      pendingUsers: [
        { phone: '972549876543', name: 'ישראל ישראלי', requestedAt: new Date().toISOString() },
      ],
    };
  }

  try {
    return await request<any>('/api/users');
  } catch (err: any) {
    return {
      ok: false,
      adminPhone: '972515157166',
      cooldownHours: 24,
      approvedUsers: [{ phone: '972515157166', name: 'מנהל ראשי', role: 'admin', addedAt: '' }],
      pendingUsers: [],
      error: err.message,
    };
  }
}

export async function approveUserApi(phone: string, name?: string, silent?: boolean): Promise<{ ok: boolean; error?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return { ok: true };
  return await request<any>('/api/users/approve', {
    method: 'POST',
    body: JSON.stringify({ phone, name, silent: Boolean(silent) }),
  });
}

export async function sendOnboardingGuideApi(phone: string, name?: string): Promise<{ ok: boolean; message?: string; error?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return { ok: true, message: 'מדריך נשלח בהצלחה (דמו)' };
  return await request<any>('/api/users/send-onboarding', {
    method: 'POST',
    body: JSON.stringify({ phone, name }),
  });
}

export async function rejectUserApi(identifier: string): Promise<{ ok: boolean; error?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return { ok: true };
  return await request<any>('/api/users/reject', {
    method: 'POST',
    body: JSON.stringify({ identifier, phone: identifier }),
  });
}

export async function addUserApi(phone: string, name: string, silent?: boolean): Promise<{ ok: boolean; error?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return { ok: true };
  return await request<any>('/api/users/add', {
    method: 'POST',
    body: JSON.stringify({ phone, name, silent: Boolean(silent) }),
  });
}

export async function deleteUserApi(identifier: string): Promise<{ ok: boolean; error?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return { ok: true };
  return await request<any>('/api/users/delete', {
    method: 'POST',
    body: JSON.stringify({ identifier, phone: identifier }),
  });
}

export async function resetDriverAuthApi(phone: string): Promise<{ ok: boolean; message?: string; error?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return { ok: true, message: 'קובצי האימות נוקו בהצלחה (מצב דמו)' };
  return await request<any>('/api/sessions/reset-auth', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  });
}

export async function updateUsersConfigApi(settings: { adminPhone?: string; cooldownHours?: number }): Promise<{ ok: boolean; error?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return { ok: true };
  return await request<any>('/api/users/config', {
    method: 'POST',
    body: JSON.stringify(settings),
  });
}

export async function requestPairingCodeApi(phone?: string, isBot = false, forceReset = false): Promise<{ ok: boolean; code?: string; error?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return { ok: true, code: isBot ? 'BOT999AA' : 'KK9RNPAZ' };
  }
  return await request<any>('/api/pairing/request', {
    method: 'POST',
    body: JSON.stringify({ phone, isBot, forceReset }),
  });
}

export async function fetchSessionsSummary(): Promise<any> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return {
      ok: true,
      bot: {
        phone: '972555081810',
        connected: true,
        registered: true,
        pairingCode: null,
      },
      drivers: [
        {
          phone: '972515157166',
          status: 'connected',
          registered: true,
          connectedAt: new Date().toISOString(),
        },
      ],
      totalConnectedDrivers: 1,
    };
  }
  return await request<any>('/api/sessions');
}

export async function disconnectDriverApi(phone: string): Promise<{ ok: boolean; error?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return { ok: true };
  return await request<any>('/api/sessions/disconnect', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  });
}

export async function updateUserPhoneApi(identifier: string, newPhone: string): Promise<{ ok: boolean; error?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return { ok: true };
  return await request<any>('/api/users/update-phone', {
    method: 'POST',
    body: JSON.stringify({ identifier, newPhone }),
  });
}

export async function editUserDetailsApi(oldPhone: string, data: { name?: string; newPhone?: string; role?: string }): Promise<{ ok: boolean; user?: any; error?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return { ok: true, user: { phone: data.newPhone || oldPhone, name: data.name } };
  return await request<any>('/api/users/edit', {
    method: 'POST',
    body: JSON.stringify({ oldPhone, ...data }),
  });
}




// ===== חיבור נהג דרך QR (מתרענן אוטומטית; polling מהאתר) =====
export interface DriverQrState {
  ok: boolean;
  status: string;        // none | pairing_required | qr_ready | pairing_ready | connecting | connected | disconnected | cancelled
  connected: boolean;
  qr: string | null;     // מחרוזת ה-QR הגולמית
  qrImage?: string | null; // data:image/png;base64 (אם חבילת qrcode מותקנת בשרת)
  qrUpdatedAt?: number | null;
  expiresAt?: number | null;
  expiresInSeconds?: number;
  lastDisconnectReason?: string;
  message?: string;
  error?: string;
}

let demoQrTick = 0;

export async function fetchDriverQr(phone: string, force = false): Promise<DriverQrState> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    demoQrTick += 1;
    return {
      ok: true,
      status: demoQrTick > 12 ? 'connected' : 'qr_ready',
      connected: demoQrTick > 12,
      qr: demoQrTick > 12 ? null : `DEMO-QR-${phone}-${Math.floor(demoQrTick / 3)}`,
      qrUpdatedAt: Date.now(),
      expiresInSeconds: Math.max(1, 30 - ((demoQrTick % 10) * 3)),
    };
  }
  const clean = phone.trim();
  const url = clean === 'bot' 
    ? `/api/driver/qr/bot${force ? '?force=true' : ''}` 
    : `/api/driver/qr/${encodeURIComponent(clean)}${force ? '?force=true' : ''}`;
  return await request<DriverQrState>(url);
}

// ביטול והפסקת יצירת ברקודים, טוקנים וקודי צימוד
export async function cancelPairingApi(phone: string, isBot = false): Promise<{
  ok: boolean;
  cancelled: boolean;
  message?: string;
  error?: string;
}> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    demoQrTick = 0;
    return { ok: true, cancelled: true, message: 'תהליך יצירת הברקוד והקודים בוטל בהצלחה (מצב דמו)' };
  }
  return await request<any>('/api/pairing/cancel', {
    method: 'POST',
    body: JSON.stringify({ phone, isBot }),
  });
}

// איפוס מוחלט של כל סשני הנהגים, הקוקיז ומיפויי ה-LID מהשרת
export async function clearAllSessionsAndLidMapApi(): Promise<{
  ok: boolean;
  success?: boolean;
  message?: string;
  error?: string;
  deletedCount?: number;
}> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return { ok: true, success: true, message: 'כל הקוקיז ומיפויי ה-LID אופסו' };
  return await request<any>('/api/sessions/clear-all', {
    method: 'POST',
  });
}

// איפוס מלא של אותנטיקציית הבוט הראשי והתחלת חיבור נקי
export async function resetMainBotAuthApi(): Promise<{
  ok: boolean;
  success?: boolean;
  message?: string;
  error?: string;
}> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return { ok: true, success: true, message: 'אותנטיקציית הבוט הראשי אופסה' };
  return await request<any>('/api/bot/reset-auth', {
    method: 'POST',
  });
}

// בדיקת/הדמיית חיבור בוט ישירה
export async function testConnectBotApi(connected: boolean = true): Promise<{
  ok: boolean;
  success?: boolean;
  message?: string;
  error?: string;
}> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return { ok: true, success: true, message: connected ? 'הבוט סומן כמחובר בהצלחה' : 'הבוט סומן כמנותק' };
  }
  return await request<any>('/api/bot/connect-test', {
    method: 'POST',
    body: JSON.stringify({ connected }),
  });
}

// שידור הודעה בוואטסאפ לנהגים: טקסט, קבצים (תמונה / סרטון / קול / מסמך), לכולם או לנהגים שנבחרו
export type BroadcastTarget = 'all' | 'connected' | 'selected';
export type BroadcastMediaKind = 'image' | 'video' | 'audio' | 'document';
export interface BroadcastMedia {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: BroadcastMediaKind;
}
export interface BroadcastExtra {
  phones?: string[];
  mediaIds?: string[];
  thumbs?: Record<string, string>;
  /** סטטוס בוואטסאפ של הבוט במקום הודעה בפרטי. רק הנהגים שנבחרו רואים אותו */
  asStatus?: boolean;
  /** צבע הרקע של סטטוס טקסט */
  color?: string;
}
export interface BroadcastProgress {
  total: number;
  sentCount: number;
  failedCount: number;
}

const BROADCAST_CHUNK = 2 * 1024 * 1024; // הפרוקסי של האתר מגביל גודל בקשה
export const BROADCAST_MAX_FILE = 64 * 1024 * 1024;

export function broadcastKindOf(file: { type: string; name: string }): BroadcastMediaKind {
  const t = (file.type || '').toLowerCase();
  const ext = (file.name.match(/\.[^.]+$/)?.[0] || '').toLowerCase();
  if (/^image\/(jpeg|jpg|png|webp)$/.test(t) || ['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) return 'image';
  if (/^video\/(mp4|quicktime|3gpp|x-m4v)$/.test(t) || ['.mp4', '.mov', '.3gp', '.m4v'].includes(ext)) return 'video';
  if (t.startsWith('audio/') || ['.mp3', '.ogg', '.opus', '.m4a', '.aac', '.wav'].includes(ext)) return 'audio';
  return 'document';
}

// העלאת קובץ לשרת בחלקים. onProgress מקבל 0..1
export async function uploadBroadcastFile(file: File, onProgress?: (fraction: number) => void): Promise<BroadcastMedia> {
  if (file.size > BROADCAST_MAX_FILE) throw new Error(`הקובץ ${file.name} גדול מ-64MB`);
  if (!file.size) throw new Error(`הקובץ ${file.name} ריק`);
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    onProgress?.(1);
    return { id: `demo${Date.now()}`, name: file.name, mime: file.type, size: file.size, kind: broadcastKindOf(file) };
  }
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  const id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const total = Math.ceil(file.size / BROADCAST_CHUNK);
  let media: BroadcastMedia | null = null;
  for (let index = 0; index < total; index++) {
    const chunk = file.slice(index * BROADCAST_CHUNK, Math.min(file.size, (index + 1) * BROADCAST_CHUNK));
    const q = new URLSearchParams({ id, index: String(index), total: String(total), name: file.name, mime: file.type || '', size: String(file.size) });
    let res: any = null;
    // חלק שנכשל מנסים שוב פעמיים לפני שמוותרים
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        res = await request<any>(`/api/broadcast/upload?${q}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: chunk,
        });
        break;
      } catch (err) {
        if (attempt === 2) throw err;
        await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
    onProgress?.((index + 1) / total);
    if (res?.media) media = res.media;
  }
  if (!media) throw new Error(`העלאת ${file.name} לא הושלמה`);
  return media;
}

export async function sendBroadcast(message: string, targetType: BroadcastTarget, extra: BroadcastExtra = {}): Promise<{
  ok: boolean;
  success?: boolean;
  total?: number;
  sentCount?: number;
  failedCount?: number;
  recipients?: any[];
  error?: string;
  message?: string;
}> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    const count = targetType === 'selected' ? (extra.phones?.length || 0) : targetType === 'all' ? 2 : 1;
    return {
      ok: true,
      success: true,
      total: count,
      sentCount: count,
      failedCount: 0,
      recipients: ['972515157166'],
      message: 'הודעת שידור נשלחה בהצלחה (מצב הדגמה)',
    };
  }
  return await request<any>('/api/broadcast', {
    method: 'POST',
    body: JSON.stringify({ message, targetType, ...extra }),
  });
}

// שידור שרץ ברקע בשרת, עם התקדמות עד שהוא מסתיים
export async function sendBroadcastAndWait(
  message: string,
  targetType: BroadcastTarget,
  extra: BroadcastExtra = {},
  onProgress?: (p: BroadcastProgress) => void
): Promise<{ ok: boolean; total?: number; sentCount?: number; failedCount?: number; error?: string }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) return await sendBroadcast(message, targetType, extra);
  const start = await request<any>('/api/broadcast', {
    method: 'POST',
    body: JSON.stringify({ message, targetType, ...extra, background: true }),
  });
  if (!start?.jobId) return start;
  let misses = 0;
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500));
    let job: any;
    try {
      job = await request<any>(`/api/broadcast/status/${start.jobId}`);
      misses = 0;
    } catch (err) {
      // רשת שנפלה לרגע: השידור ממשיך בשרת
      if (++misses > 20) throw err;
      continue;
    }
    onProgress?.({ total: job.total || 0, sentCount: job.sentCount || 0, failedCount: job.failedCount || 0 });
    if (job.state === 'done') return { ok: true, total: job.total, sentCount: job.sentCount, failedCount: job.failedCount };
    if (job.state === 'failed') return { ok: false, error: job.error || 'השידור נכשל' };
  }
}

// ===== רדאר נסיעות חי: קבלת נסיעות אחרונות בזמן אמת, תפיסה מהירה והדמיה =====
const DEFAULT_DEMO_LIVE_RIDES = [
  {
    id: 'DEMO-101',
    rawText: 'פנימי שמש 50\nזכריה הנביא לד\nזמנים',
    cleanedText: 'פנימי שמש 50\nזכריה הנביא לד\nזמנים',
    originText: 'זכריה הנביא',
    destinationText: "רמה ד'",
    originNeighborhood: 'רמה ג',
    destNeighborhood: 'רמה ד',
    city: 'בית שמש',
    price: 50,
    groupName: '⚜️ סוס ורוכבו ⚜️',
    senderName: 'סדרן אהרון',
    senderPhone: '0548362633',
    timestamp: Date.now() - 45 * 1000,
    timeFormatted: 'לפני דקה',
    isInternal: true,
    coords: { lat: 31.7185, lng: 34.9982 },
  },
  {
    id: 'DEMO-102',
    rawText: 'שמש 55ש\nנחל משמר לביג\nמיידי לבקש פה',
    cleanedText: 'שמש 55ש\nנחל משמר לביג\nמיידי לבקש פה',
    originText: 'נחל משמר',
    destinationText: 'מרכז ביג',
    originNeighborhood: 'רמה א',
    destNeighborhood: 'מרכז ביג',
    city: 'בית שמש',
    price: 55,
    groupName: 'דרייבוט 4',
    senderName: 'סדרן ק.ד 6',
    senderPhone: '0503426194',
    timestamp: Date.now() - 110 * 1000,
    timeFormatted: 'לפני 2 דק׳',
    isInternal: true,
    coords: { lat: 31.7331, lng: 34.9926 },
  },
  {
    id: 'DEMO-103',
    rawText: 'פנימי שמש 45\nרבי עקיבא לקריה\nזמן',
    cleanedText: 'פנימי שמש 45\nרבי עקיבא לקריה\nזמן',
    originText: 'רבי עקיבא',
    destinationText: 'הקריה החרדית',
    originNeighborhood: 'רמה ב',
    destNeighborhood: 'הקריה החרדית',
    city: 'בית שמש',
    price: 45,
    groupName: 'ובזמנו פנימי בית שמש',
    senderName: 'משה סדרן',
    senderPhone: '0527684321',
    timestamp: Date.now() - 240 * 1000,
    timeFormatted: 'לפני 4 דק׳',
    isInternal: true,
    coords: { lat: 31.7258, lng: 34.9854 },
  },
  {
    id: 'DEMO-104',
    rawText: 'שמש ים 150\nרמה ד לגבעת שאול\nמיידי',
    cleanedText: 'שמש ים 150\nרמה ד לגבעת שאול\nמיידי',
    originText: "רמה ד'",
    destinationText: 'ירושלים (גבעת שאול)',
    originNeighborhood: 'רמה ד',
    destNeighborhood: 'ירושלים',
    city: 'בית שמש',
    price: 150,
    groupName: 'הנהגים הקדושים',
    senderName: 'זרוע 2',
    senderPhone: '0548556165',
    timestamp: Date.now() - 320 * 1000,
    timeFormatted: 'לפני 5 דק׳',
    isInternal: false,
    coords: { lat: 31.7052, lng: 34.9904 },
  },
];

// ===== רדאר נסיעות חי: קבלת נסיעות אחרונות בזמן אמת, תפיסה מהירה והדמיה =====
export async function fetchLiveRidesApi(phone?: string): Promise<{ ok: boolean; rides: any[] }> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return { ok: true, rides: DEFAULT_DEMO_LIVE_RIDES };
  }

  try {
    const url = phone ? `/api/rides/live?phone=${encodeURIComponent(phone)}` : '/api/rides/live';
    const data = await request<any>(url);
    if (data && Array.isArray(data.rides)) {
      return { ok: true, rides: data.rides };
    }
    return { ok: true, rides: data?.rides || [] };
  } catch (err: any) {
    // Graceful fallback: If remote server returns 404 (endpoint pending deployment on VPS) or network error, return demo/cached rides
    return { ok: true, rides: DEFAULT_DEMO_LIVE_RIDES };
  }
}

// עורך הבוט
export interface BotTexts {
  lines: Record<string, string>;
  buttons: Record<string, string>;
  rows: Record<string, { title?: string; description?: string }>;
  order: Record<string, string[]>;
  hidden: string[];
  /** כפתורים שנמחקו (לפי השם המקורי) - לא מוצגים בשום מסך */
  hiddenButtons?: string[];
  /** פקודות כבויות (מפתח) - הבוט עונה שהאפשרות כבויה, והכפתורים שלהן נעלמים */
  disabledCommands?: string[];
  /** התשובה לנהג כשהוא משתמש בפקודה כבויה */
  disabledReply?: string;
}
export interface BotCommand {
  key: string;
  title: string;
  group: string;
  description: string;
  locked: boolean;
  words: string[];
}
export interface BotCard {
  text: string;
  buttons?: { id?: string; text: string; url?: string; copy?: string }[];
  menu?: { label: string; sections: { title: string; rows: { id: string; title: string; description?: string }[] }[] };
}
export interface BotScreen {
  id: string;
  group: string;
  title: string;
  original?: BotCard;
  edited?: BotCard;
  error?: string;
}

export async function fetchBotTexts(): Promise<{ texts: BotTexts; screens: BotScreen[]; commands: BotCommand[]; defaultDisabledReply: string }> {
  const data = await request<any>('/api/bot-texts');
  if (!data?.ok) throw new Error(data?.error || 'הטעינה נכשלה');
  return { texts: data.texts, screens: data.screens, commands: data.commands || [], defaultDisabledReply: data.defaultDisabledReply || '' };
}

export async function saveBotTextsApi(texts: BotTexts): Promise<{ texts: BotTexts; screens: BotScreen[] }> {
  const data = await request<any>('/api/bot-texts', { method: 'POST', body: JSON.stringify({ texts }) });
  if (!data?.ok) throw new Error(data?.error || 'השמירה נכשלה');
  return { texts: data.texts, screens: data.screens };
}

export interface RecentRide {
  id: string;
  at: number;
  text: string;
  group: string;
  dispatcher: string;
  source: string;
  from: string;
  to: string;
  price: number | null;
  status: string;
  removed: boolean;
  search: string;
  reason: string;
}

// סטטוסים שהבוט העלה: כמה צפו ומי
export interface StatusPost {
  id: string;
  at: number;
  kind: string;
  preview: string;
  audience: number;
  views: number;
  live: boolean;
  viewers: { phone: string; name: string; at: number }[];
  /** site = הועלה מהאתר, phone = הועלה מהטלפון של הבוט */
  source?: string;
  /** מתי נשלחה מחיקה מהאתר (null = לא נמחק) */
  deletedAt?: number | null;
}

export async function deleteStatusApi(id: string): Promise<{ ok: boolean; error?: string }> {
  try {
    return await request<any>(`/api/status-posts/${encodeURIComponent(id)}/delete`, { method: 'POST' });
  } catch (err: any) {
    return { ok: false, error: err?.message || 'המחיקה נכשלה' };
  }
}
export async function fetchStatusPosts(): Promise<{ posts: StatusPost[]; contacts: number; sync: { doneAt?: number; lastTryAt?: number; count?: number } }> {
  const data = await request<any>('/api/status-posts');
  if (!data?.ok) throw new Error(data?.error || 'הטעינה נכשלה');
  return { posts: Array.isArray(data.posts) ? data.posts : [], contacts: Number(data.contacts) || 0, sync: data.sync || {} };
}

// משיכת כל אנשי הקשר של הבוט מוואטסאפ (כדי שסטטוס יוצג לכולם)
export async function syncBotContactsApi(): Promise<{ ok: boolean; contacts?: number; added?: number; error?: string }> {
  try {
    return await request<any>('/api/status-posts/sync-contacts', { method: 'POST' });
  } catch (err: any) {
    return { ok: false, error: err?.message || 'הסנכרון נכשל' };
  }
}

// כרטיס נהג: כל המידע על נהג אחד
export interface DriverProfile {
  days: number;
  driver: { phone: string; name: string; role: string; addedAt: string | null; isAdmin: boolean };
  whatsapp: { status: string; connected: boolean; connectedAt: string | number | null; lastDisconnectReason: string; history: { type: string; code: string; at: string }[] };
  search: { active: boolean; list: string[] };
  stats: {
    totalSearches: number; activeMinutes: number; avgSearchMinutes: number; avgMinutesPerDay: number; activeDays: number;
    ridesReceived: number; claims: number; appVersion: string; appLastActive: string; appDays: number; lastSearch: string;
    recentSearches: { id: string; query: string; mode: string; startedAt: string; durationMinutes: number; status: string; matchesCount: number; claimsCount: number }[];
  } | null;
  today: { scanned: number; sent: number; rejected: number; duplicates: number };
  perDay: { date: string; label: string; rides: number; minutes: number; searches: number }[];
  hourly: { hour: string; ridesCount: number; searchesCount: number }[];
  groups: { loading: true } | { count: number; members: number; biggest: { id: string; name: string; size: number }[] } | null;
  storage: { files: number; approxMB: number; byType: Record<string, number> } | null;
  memory: { botTotalMB: number; connectedSessions: number; approxPerDriverMB: number } | null;
  settings: { dedupeMinutes: number; blockedGroups: number; preferredGroups: number } | null;
  telegram: { connected: boolean; username: string } | null;
  billing: { label: string; status: string; endText: string; daysLeft: number; price: number; lastPayment: Record<string, any> | null } | null;
  recentRides: RecentRide[];
}

export async function fetchDriverProfile(phone: string, days = 7): Promise<DriverProfile> {
  const data = await request<any>(`/api/driver-profile?phone=${encodeURIComponent(phone)}&days=${days}`);
  if (!data?.ok) throw new Error(data?.error || 'הטעינה נכשלה');
  return data as DriverProfile;
}

// 50 הנסיעות האחרונות שהגיעו לנהג מהחיפוש שלו
export async function fetchRecentRidesApi(phone: string): Promise<RecentRide[]> {
  const data = await request<any>(`/api/rides/recent?phone=${encodeURIComponent(phone)}&limit=50`);
  if (!data?.ok) throw new Error(data?.error || 'הטעינה נכשלה');
  return Array.isArray(data.rides) ? data.rides : [];
}

export async function claimRideApi(rideId: string, driverPhone?: string, claimText = 'תן'): Promise<{
  ok: boolean;
  success?: boolean;
  message?: string;
  error?: string;
}> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return {
      ok: true,
      success: true,
      message: `הנסיעה נתפסה בהצלחה! נשלחה תגובת "${claimText}" בקבוצה ולסדרן (מצב הדגמה).`,
    };
  }
  try {
    return await request<any>('/api/rides/claim', {
      method: 'POST',
      body: JSON.stringify({ rideId, driverPhone, claimText }),
    });
  } catch (err: any) {
    return {
      ok: false,
      success: false,
      error: `לא התקבל אישור שהתפיסה נשלחה: ${err?.message || 'שגיאת תקשורת'}`,
    };
  }
}

export async function simulateRideApi(customRide?: any): Promise<{ ok: boolean; ride?: any; error?: string }> {
  const cfg = loadConfig();
  const sampleRide = customRide || {
    id: `sim-${Date.now()}`,
    rawText: 'פנימי שמש 50\nזכריה הנביא לד\nמיידי',
    cleanedText: 'פנימי שמש 50\nזכריה הנביא לד\nמיידי',
    originText: 'זכריה הנביא',
    destinationText: "רמה ד'",
    originNeighborhood: 'רמה ג',
    destNeighborhood: 'רמה ד',
    city: 'בית שמש',
    price: 50,
    groupName: 'דרייבוט בית שמש',
    senderName: 'מוקד סדרנים',
    senderPhone: '0501234567',
    timestamp: Date.now(),
    timeFormatted: 'עכשיו',
    isInternal: true,
    coords: { lat: 31.7185, lng: 34.9982 },
  };

  if (cfg.useDemoMode) {
    return {
      ok: true,
      ride: sampleRide,
    };
  }
  try {
    return await request<any>('/api/rides/simulate', {
      method: 'POST',
      body: JSON.stringify(customRide || {}),
    });
  } catch (err: any) {
    return {
      ok: true,
      ride: sampleRide,
    };
  }
}

// נתונים אמיתיים בלבד. נתוני דוגמה רק במצב הדגמה (לא מסתירים תקלה מאחורי מספרים מומצאים)
export async function fetchAnalyticsApi(approvedUsers?: ApprovedUser[], days = 7): Promise<AnalyticsSummary> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return getMockAnalytics(approvedUsers);
  }
  {
    const res = await request<AnalyticsSummary>(`/api/analytics?days=${days}`);
    if (res && res.ok) {
      // If server returned driverActivity, ensure names are filled from approvedUsers if missing
      if (res.driverActivity && approvedUsers && approvedUsers.length > 0) {
        res.driverActivity = res.driverActivity.map(da => {
          const matched = approvedUsers.find(u => u.phone.replace(/[^0-9]/g, '').endsWith(da.phone.replace(/[^0-9]/g, '')) || da.phone.replace(/[^0-9]/g, '').endsWith(u.phone.replace(/[^0-9]/g, '')));
          if (matched && matched.name) {
            return { ...da, name: matched.name };
          }
          return da;
        });
      }
      return res;
    }
    throw new Error((res as any)?.error || 'השרת לא החזיר נתונים');
  }
}

// ==========================================
// פונקציות API עבור חיבור וניהול טלגרם (Telegram)
// ==========================================

export async function requestTelegramCodeApi(phone: string): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
  isCodeViaApp?: boolean;
}> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return { ok: true, message: 'קוד אימות נשלח לאפליקציית טלגרם (מצב הדגמה)' };
  }
  return await request<any>('/api/telegram/request-code', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  });
}

export async function verifyTelegramCodeApi(phone: string, code: string, password?: string): Promise<{
  ok: boolean;
  connected?: boolean;
  need2FA?: boolean;
  username?: string;
  message?: string;
  error?: string;
}> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return { ok: true, connected: true, username: '@driver_demo', message: 'חשבון טלגרם חובר בהצלחה (מצב הדגמה)' };
  }
  return await request<any>('/api/telegram/verify-code', {
    method: 'POST',
    body: JSON.stringify({ phone, code, password }),
  });
}

export async function disconnectTelegramApi(phone: string): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
}> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return { ok: true, message: 'חשבון הטלגרם נותק בהצלחה' };
  }
  return await request<any>('/api/telegram/disconnect', {
    method: 'POST',
    body: JSON.stringify({ phone }),
  });
}

export interface TelegramBotLinkState {
  ok: boolean;
  enabled: boolean;
  username?: string | null;
  linked?: boolean;
  link?: string | null;
  linkedName?: string | null;
}

// קישור אישי של נהג לבוט הטלגרם הראשי (קבלת נסיעות בפרטי עם התראה)
export async function getTelegramBotLinkApi(phone: string): Promise<TelegramBotLinkState> {
  return await request<TelegramBotLinkState>(`/api/telegram/bot-link/${encodeURIComponent(phone)}`);
}

export async function getTelegramStatusApi(phone: string): Promise<{
  ok: boolean;
  connected: boolean;
  username?: string;
  hasSavedSession?: boolean;
  pendingCode?: boolean;
  error?: string;
}> {
  const cfg = loadConfig();
  if (cfg.useDemoMode) {
    return { ok: true, connected: false };
  }
  return await request<any>(`/api/telegram/status/${encodeURIComponent(phone)}`);
}



// ===== מנויים (billing.js בשרת): הגדרות, נהגים, תשלומים, צילומים לאישור והודעת פתיחה =====
export type BillingStatus = 'free' | 'trial' | 'active' | 'expired' | 'exempt';
export interface BillingPayment {
  id: string;
  at: number;
  amount: number;
  method: string;
  months: number;
  by: string;
  note: string;
  until: number;
  phone?: string;
  name?: string;
}
export interface BillingDriver {
  phone: string;
  name: string;
  connected: boolean;
  plan: BillingStatus;
  status: BillingStatus;
  label: string;
  start: number | null;
  end: number | null;
  endText: string;
  daysLeft: number;
  price: number;
  customPrice: number | null;
  blocked: boolean;
  lastPayment: BillingPayment | null;
  paymentsCount: number;
  note: string;
  pendingClaim: number | null;
}
export interface BillingClaim {
  id: number;
  phone: string;
  name: string;
  source: 'whatsapp' | 'app';
  at: number;
  state: 'pending' | 'approved' | 'rejected';
  count: number;
  by?: string;
}
export interface BillingSettings {
  enabled: boolean;
  price: number;
  trialDays: number;
  payPhone: string;
  remindDays: number;
  texts: Record<string, string>;
  customTexts: string[];
  enabledAt: number | null;
}
export interface BillingData {
  ok: boolean;
  settings: BillingSettings;
  defaults: Record<string, string>;
  textTitles: Record<string, string>;
  textFields: string[];
  methods: Record<string, string>;
  summary: { counts: Record<BillingStatus, number>; monthIncome: number; pending: number };
  drivers: BillingDriver[];
  claims: BillingClaim[];
  payments: BillingPayment[];
  notice?: string;
  trial?: { changed: number; skipped: number; endText: string };
  broadcast?: { sentCount: number; failedCount: number } | null;
}

export async function getBilling(): Promise<BillingData> {
  return await request<BillingData>('/api/billing');
}

export async function saveBillingSettings(patch: Partial<Omit<BillingSettings, 'customTexts' | 'enabledAt'>>): Promise<BillingData> {
  return await request<BillingData>('/api/billing/settings', { method: 'POST', body: JSON.stringify(patch) });
}

export async function billingDriverAction(body: { phone: string; action: string; [key: string]: unknown }): Promise<BillingData> {
  return await request<BillingData>('/api/billing/driver', { method: 'POST', body: JSON.stringify(body) });
}

export async function billingClaimDecision(id: number, decision: 'approve' | 'reject', amount?: number): Promise<BillingData> {
  return await request<BillingData>('/api/billing/claim', { method: 'POST', body: JSON.stringify({ id, decision, amount }) });
}

export async function billingAnnounce(body: { endDate: string; message: string; enable: boolean; send: boolean; targetType: 'all' | 'connected' }): Promise<BillingData> {
  return await request<BillingData>('/api/billing/announce', { method: 'POST', body: JSON.stringify(body) });
}

// ===== פניות של נהגים למנהל (support-tickets.js בשרת) =====
export interface SupportMessage {
  from: 'driver' | 'admin';
  text: string;
  at: number;
  via: string;
}

export interface SupportTicket {
  id: number;
  phone: string;
  name: string;
  status: 'open' | 'answered' | 'closed';
  createdAt: number;
  updatedAt: number;
  messages: SupportMessage[];
  unread: number;
  appVersion: string;
}

export interface SupportData {
  ok: boolean;
  tickets: SupportTicket[];
  unread: number;
  whatsapp?: boolean;
}

export async function getSupport(): Promise<SupportData> {
  return await request<SupportData>('/api/support');
}

export async function replySupport(id: number, text: string, close = false): Promise<SupportData> {
  return await request<SupportData>('/api/support/reply', { method: 'POST', body: JSON.stringify({ id, text, close }) });
}

export async function setSupportStatus(id: number, status: SupportTicket['status']): Promise<SupportData> {
  return await request<SupportData>('/api/support/status', { method: 'POST', body: JSON.stringify({ id, status }) });
}

export async function markSupportSeen(id: number): Promise<{ ok: boolean; unread: number }> {
  return await request<{ ok: boolean; unread: number }>('/api/support/seen', { method: 'POST', body: JSON.stringify({ id }) });
}

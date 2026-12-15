export type LogType = 'scan' | 'sent' | 'rejected' | 'duplicate' | 'command' | 'system' | 'error';

export interface LogItem {
  id?: string;
  t: number;
  timestamp?: number;
  time?: string;
  date?: string;
  type: LogType;
  message: string;
  text?: string;
  reason?: string;
  groupId?: string;
  sender?: string;
  matchedCity?: string;
  [key: string]: any;
}

export interface ErrorReport {
  id: string;
  t: number;
  timestamp: number;
  time: string;
  date: string;
  category: string;
  message: string;
  stack?: string | null;
  details?: Record<string, any>;
  /** כמה פעמים השגיאה חזרה (שגיאות זהות מתאחדות לשורה אחת) */
  count?: number;
  firstAt?: number;
  lastAt?: number;
  /** הסבר קצר: מה זה אומר ומה לבדוק */
  hint?: string;
  /** מצב המערכת ברגע השגיאה: גרסת קוד, שרת, חיבורי וואטסאפ, עומס */
  context?: Record<string, any>;
  /** מה קרה בבוט רגע לפני השגיאה */
  trail?: string[];
}

export interface DriverState {
  active: boolean;
  mode: 'internal' | 'from' | 'route' | 'reduce' | 'near' | 'to' | null;
  origin: string | null;
  destination: string | null;
  displayText: string;
  describe?: string;
}

export interface ServerMetrics {
  cpuLoad: string;
  loadAvg?: string[];
  ramUsageMB: number;
  ramPercentage: number;
  ramUsedMB?: number;
  ramTotalMB?: number;
  uptime: number;
  hostUptime?: number;
  cores?: number;
  processUptimeMs?: number;
  pm2?: string;
  node?: string;
  /** ניטור השרת: מעבד של הבוט, עיכוב בעיבוד הודעות, דיסק */
  health?: {
    last?: { cpuPct: number; lagMs: number; rssMB: number; freeMemMB: number; load1: number } | null;
    avg10m?: { cpuPct: number; lagMs: number; rssMB: number } | null;
    peak1h?: { cpuPct: number; lagMs: number } | null;
    alerting?: string[];
    disk?: { freeGB: number; totalGB: number; freeInodesPct: number; usedInodes: number; totalInodes: number } | null;
  } | null;
}

export interface BotStats {
  day?: string;
  scanned: number;
  sent: number;
  rejected: number;
  duplicates: number;
  commands: number;
  groups?: number;
  dedupeSize?: number;
  pendingUsersCount?: number;
  approvedUsersCount?: number;
  totalConnectedDrivers?: number;
}

export interface BotSettings {
  dedupeMinutes?: number;
  defaultCity?: string;
  strictDirection?: boolean;
  debugFilter?: boolean;
  notifyOnReset?: boolean;
  [key: string]: any;
}

export interface WhatsAppState {
  connected: boolean;
  registered?: boolean;
  state?: string | null;
  pairingCode?: string | null;
  lastDisconnectReason?: string;
  botPhone?: string;
  adminPhone?: string;
  connectedDriversCount?: number;
  disconnectedSince?: number | null;
  disconnectedMinutes?: number;
  alertSent30Min?: boolean;
}

export interface DriverSessionItem {
  phone: string;
  status: 'connected' | 'disconnected' | 'pairing_required' | 'pairing_ready' | string;
  registered?: boolean;
  pairingCode?: string | null;
  lastDisconnectReason?: string;
  connectedAt?: string;
}

export interface SessionsSummary {
  bot: WhatsAppState;
  drivers: DriverSessionItem[];
  totalConnectedDrivers: number;
}

export interface StatusPayload {
  ok: boolean;
  apiVersion?: number;
  wa: WhatsAppState;
  sessions?: SessionsSummary;
  search: DriverState;
  server: ServerMetrics;
  stats: BotStats;
  settings?: BotSettings;
  ramUsageMB?: number;
  ramPercentage?: number;
  cpuLoad?: string;
  uptime?: number;
}

export interface ConnectionConfig {
  baseUrl: string;
  useProxy: boolean;
  useDemoMode: boolean;
  pollIntervalMs: number;
}

export interface CityAlias {
  id: string;
  shortcut: string;
  city: string;
  note?: string;
}

export interface SpamTrimRule {
  id: string;
  enabled: boolean;
  name: string;
  pattern: string;
  isRegex?: boolean;
}

export interface ApprovedUser {
  id?: string;
  phone: string;
  name: string;
  role: 'admin' | 'driver' | 'user';
  addedAt: string;
  lid?: string;
  mappedPhone?: string;
  telegramPhone?: string;
  telegramUsername?: string;
  telegramConnected?: boolean;
  telegramConnectedAt?: string | null;
  connectionStatus?: 'connected' | 'disconnected' | 'pairing_required' | 'pairing_ready' | string;
  searchState?: DriverState;
  connectedAt?: string | null;
}

export interface PendingUser {
  id?: string;
  phone: string;
  name: string;
  requestedAt: string;
  lid?: string;
  mappedPhone?: string;
}

export interface UsersDataPayload {
  ok: boolean;
  botPhone?: string;
  adminPhone: string;
  cooldownHours: number;
  approvedUsers: ApprovedUser[];
  pendingUsers: PendingUser[];
}

export interface LiveRideItem {
  id: string;
  rawText: string;
  cleanedText: string;
  originText: string;
  destinationText: string;
  originNeighborhood?: string;
  destNeighborhood?: string;
  city: string;
  price?: number | null;
  groupName: string;
  senderName: string;
  senderPhone: string;
  cleanDispatcher?: string;
  timestamp: number;
  createdAt?: number;
  timeFormatted: string;
  isInternal: boolean;
  coords?: { lat: number; lng: number } | null;
  distanceKm?: number | null;
  driveTimeMinutes?: number | null;
  wazeUrl?: string;
  isDriveBot?: boolean;
  drivebotUrl?: string | null;
  drivebotCommand?: string | null;
  drivebotPhone?: string | null;
  isTelegram?: boolean;
  telegramUrl?: string | null;
  telegramChatId?: string | number | null;
  telegramMsgId?: number | null;
  hasInlineButtons?: boolean;
  buttonsList?: Array<{ text: string; url?: string | null; hasCallback?: boolean }>;
  claimUrl?: string | null;
  claimed?: boolean;
  claimedAt?: number;
  // מסלול בדוק מהשרת (describeRoute), בלי מוצא מומצא
  routeChecked?: boolean;
  originCoords?: { lat: number; lng: number } | null;
}

export interface DriverGeoLocation {
  lat: number;
  lng: number;
  label: string;
  neighborhood?: string;
  source: 'gps' | 'manual';
  updatedAt: number;
}

export interface DailyStatPoint {
  date: string;
  dayName: string;
  scanned: number;
  sent: number;
  rejected: number;
  duplicates: number;
  commands: number;
}

export interface SearchCategoryStat {
  category: string;
  name: string;
  count: number;
  percentage: number;
  avgDurationMinutes: number;
  color: string;
}

export interface RoutePopularity {
  route: string;
  origin: string;
  destination: string;
  count: number;
  activeDriversCount: number;
}

export interface HourlyTrafficPoint {
  hour: string;
  ridesCount: number;
  searchesCount: number;
}

export interface DriverSearchHistoryItem {
  id: string;
  query: string;
  mode: string;
  startedAt: string;
  durationMinutes: number;
  status: 'active' | 'completed' | 'cancelled';
  matchesCount: number;
  claimsCount?: number;
  startedAtMs?: number;
  endedAtMs?: number;
}

export interface DriverActivityItem {
  phone: string;
  name?: string;
  totalSearches: number;
  activeMinutes: number;
  currentSearch?: string;
  lastActive: string;
  /** הוואטסאפ של הנהג מחובר עכשיו */
  waConnected?: boolean;
  status: string;
  avgSearchMinutes?: number;
  avgMinutesPerDay?: number;
  activeDays?: number;
  ridesReceived?: number;
  claims?: number;
  appVersion?: string;
  appLastActive?: string;
  appDays?: number;
  lastSearch?: string;
  recentSearches?: DriverSearchHistoryItem[];
  hourlyActivity?: HourlyTrafficPoint[];
  searchCategories?: SearchCategoryStat[];
}

export interface AnalyticsSummary {
  ok: boolean;
  totalSearchesTracked: number;
  avgSearchDurationMinutes: number;
  periodDays?: number;
  totalSearchMinutes?: number;
  activeSearchesNow: number;
  peakHour: string;
  topSearchCategory: string;
  dailyStats: DailyStatPoint[];
  searchCategories: SearchCategoryStat[];
  topRoutes: RoutePopularity[];
  hourlyTraffic: HourlyTrafficPoint[];
  driverActivity: DriverActivityItem[];
}



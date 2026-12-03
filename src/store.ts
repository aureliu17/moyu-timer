import type { AppSettings, AppState, SessionKind, SlackingSession } from './types';

const LOCAL_STORAGE_KEY = 'moyu_timer_state_v1';

export const DEFAULT_STATE: AppState = {
  settings: {
    salaryMode: 'monthly',
    salaryAmount: 12000,
    workDaysPerMonth: 21.75,
    workHoursPerDay: 8,
    tags: ['放空', '带薪如厕', '茶水间', '无效开会'],
    currentTag: '放空',
    theme: 'light',
    skin: 'apricot',
    catName: '摸鱼猫',
    petScale: 1.0,
    lightingMode: 'auto',
    showMoneyAlways: true,
    soundEnabled: false,
    alwaysOnTop: true,
    autoLaunch: false,
    bossKey: 'Alt+M',
    coffeePrice: 28,
    workStartTime: '09:00',
    workEndTime: '18:00',
    lunchEnabled: true,
    lunchStartTime: '12:00',
    lunchEndTime: '13:30',
    onboardingCompleted: false,
  },
  activeSession: null,
  sessions: [],
  petPosition: null,
};

export function parseTimeHM(value: string | undefined): { hour: number; minute: number } | null {
  if (!value || !value.includes(':')) return null;
  const [hStr, mStr] = value.split(':');
  const hour = Number(hStr);
  const minute = Number(mStr);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

export function parseTimeToMinutes(value: string | undefined): number | null {
  const hm = parseTimeHM(value);
  return hm ? hm.hour * 60 + hm.minute : null;
}

/**
 * Checks whether `minute` (0..1439) lies inside [startMin, endMin).
 * Automatically handles midnight-crossing overnight ranges when startMin > endMin (e.g. 22:00 ~ 07:00)!
 */
export function isMinuteInRange(minute: number, startMin: number, endMin: number): boolean {
  if (startMin === endMin) return false;
  if (startMin < endMin) return minute >= startMin && minute < endMin;
  return minute >= startMin || minute < endMin;
}

export function isOvernightRange(startTime: string | undefined, endTime: string | undefined): boolean {
  const s = parseTimeToMinutes(startTime);
  const e = parseTimeToMinutes(endTime);
  return s !== null && e !== null && e < s;
}

/**
 * Single unified rule:
 * Returns true if `ts` is inside the configured working shift AND outside the optional break window.
 * Supports day shifts, midnight-crossing night shifts, and optional/midnight-crossing breaks.
 */
export function isInWorkingWindow(ts: number, settings: AppSettings): boolean {
  const ws = parseTimeToMinutes(settings.workStartTime || '09:00');
  const we = parseTimeToMinutes(settings.workEndTime || settings.offWorkTime || '18:00');
  if (ws === null || we === null || ws === we) return true;

  const d = new Date(ts);
  const nowMin = d.getHours() * 60 + d.getMinutes();

  if (!isMinuteInRange(nowMin, ws, we)) return false;

  if (settings.lunchEnabled !== false) {
    const ls = parseTimeToMinutes(settings.lunchStartTime || '12:00');
    const le = parseTimeToMinutes(settings.lunchEndTime || '13:30');
    if (ls !== null && le !== null && ls !== le && isMinuteInRange(nowMin, ls, le)) {
      return false;
    }
  }

  return true;
}

/**
 * Clicking the cat outside the working window (before shift, during lunch break, or after shift)
 * consistently starts Overtime mode (-¥).
 */
export function isOvertimeNow(nowMs: number, settings: AppSettings): boolean {
  return !isInWorkingWindow(nowMs, settings);
}

export function getSessionKind(session: { kind?: SessionKind; earned?: number } | null | undefined): SessionKind {
  if (!session) return 'slacking';
  if (session.kind === 'overtime') return 'overtime';
  if (typeof session.earned === 'number' && session.earned < 0) return 'overtime';
  return 'slacking';
}

export function getHourlyRate(settings: AppSettings): number {
  const amount = Math.max(0, Number(settings.salaryAmount) || 0);
  const days = Math.max(1, Number(settings.workDaysPerMonth) || 21.75);
  const hours = Math.max(1, Number(settings.workHoursPerDay) || 8);
  if (settings.salaryMode === 'hourly') return amount;
  if (settings.salaryMode === 'daily') return amount / hours;
  return amount / (days * hours);
}

export function getPerSecondRate(settings: AppSettings): number {
  return getHourlyRate(settings) / 3600;
}

export function toDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatTimeHM(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(r).padStart(2, '0')}s`;
  return `${r}s`;
}

export function getCatName(settings?: Pick<AppSettings, 'catName'> | null): string {
  const raw = (settings?.catName ?? '').trim();
  return raw ? raw.slice(0, 10) : '摸鱼猫';
}

export function formatSignedMoney(amount: number, showPlus = false): string {
  const abs = Math.abs(amount).toFixed(2);
  if (amount < -0.004) return `-¥${abs}`;
  if (showPlus && amount > 0.004) return `+¥${abs}`;
  return `¥${abs}`;
}

export function formatCompactTileMoney(earned: number): string {
  const abs = Math.abs(earned);
  if (abs <= 0.004) return '';
  if (abs < 0.5) return earned < 0 ? '-·' : '·';
  const sign = earned < 0 ? '-' : '';
  if (abs >= 1000) {
    const k = (abs / 1000).toFixed(abs >= 10000 ? 0 : 1).replace(/\.0$/, '');
    return `${sign}¥${k}k`;
  }
  return `${sign}¥${Math.round(abs)}`;
}

export function computeActiveEarned(
  state: AppState,
  nowMs: number,
): { durationSec: number; earned: number; kind: SessionKind } {
  if (!state.activeSession) return { durationSec: 0, earned: 0, kind: 'slacking' };
  const kind = getSessionKind(state.activeSession);
  const durationSec = Math.max(0, (nowMs - state.activeSession.start) / 1000);
  const gross = durationSec * getPerSecondRate(state.settings);
  const earned = kind === 'overtime' ? -gross : gross;
  return { durationSec, earned, kind };
}

export function getSessionsForDate(sessions: SlackingSession[], dateKey: string): SlackingSession[] {
  return sessions
    .filter((s) => toDateKey(s.start) === dateKey)
    .sort((a, b) => b.start - a.start);
}

/**
 * Daily harvest fish progression driven by today's NET slacking duration (in seconds).
 * 1 fish default -> 20 min (1200s) unlocks 2nd golden fish -> 45 min (2700s) unlocks 3rd rose-peach fish.
 * Kept in store.ts (zero Three.js import) so CalendarLedgerCard never pulls the 3D engine into its chunk!
 */
export function getHarvestFishCount(netSlackingSec: number): number {
  if (netSlackingSec >= 45 * 60) return 3;
  if (netSlackingSec >= 20 * 60) return 2;
  return 1;
}

/**
 * Net slacking seconds for today (slacking adds duration, overtime deducts duration!).
 * Drives the fishbowl harvest count (20m -> 2nd fish, 45m -> 3rd fish).
 */
export function computeTodayNetSlackingSec(state: AppState, nowMs: number): number {
  const todayKey = toDateKey(nowMs);
  let net = 0;
  for (const s of getSessionsForDate(state.sessions, todayKey)) {
    const kind = getSessionKind(s);
    net += kind === 'overtime' ? -s.durationSec : s.durationSec;
  }
  if (state.activeSession && toDateKey(state.activeSession.start) === todayKey) {
    const { durationSec, kind } = computeActiveEarned(state, nowMs);
    net += kind === 'overtime' ? -durationSec : durationSec;
  }
  return net;
}

export function getMonthTotals(
  state: AppState,
  year: number,
  monthZeroBased: number,
  nowMs: number,
): { dayMap: Map<string, { earned: number; durationSec: number }>; monthEarned: number; activeDays: number } {
  const dayMap = new Map<string, { earned: number; durationSec: number }>();
  let monthEarned = 0;

  for (const s of state.sessions) {
    const d = new Date(s.start);
    if (d.getFullYear() === year && d.getMonth() === monthZeroBased) {
      const key = toDateKey(s.start);
      const prev = dayMap.get(key) || { earned: 0, durationSec: 0 };
      prev.earned += s.earned;
      prev.durationSec += s.durationSec;
      dayMap.set(key, prev);
      monthEarned += s.earned;
    }
  }

  if (state.activeSession) {
    const ad = new Date(state.activeSession.start);
    if (ad.getFullYear() === year && ad.getMonth() === monthZeroBased) {
      const { earned, durationSec } = computeActiveEarned(state, nowMs);
      const key = toDateKey(state.activeSession.start);
      const prev = dayMap.get(key) || { earned: 0, durationSec: 0 };
      prev.earned += earned;
      prev.durationSec += durationSec;
      dayMap.set(key, prev);
      monthEarned += earned;
    }
  }

  let activeDays = 0;
  for (const val of dayMap.values()) {
    if (Math.abs(val.earned) > 0.001 || val.durationSec > 0) activeDays++;
  }

  return { dayMap, monthEarned, activeDays };
}

export async function loadInitialState(): Promise<AppState> {
  if (window.moyuAPI) {
    return window.moyuAPI.getState();
  }
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const mergedSettings: AppSettings = {
        ...DEFAULT_STATE.settings,
        ...(parsed.settings || {}),
      };
      if (!parsed.settings?.workEndTime && parsed.settings?.offWorkTime) {
        mergedSettings.workEndTime = parsed.settings.offWorkTime;
      }
      // Existing saved users without onboardingCompleted skip first-run onboarding smoothly
      if (parsed.settings?.onboardingCompleted === undefined) {
        mergedSettings.onboardingCompleted = true;
      }
      return {
        ...DEFAULT_STATE,
        ...parsed,
        settings: mergedSettings,
        sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      };
    }
  } catch {
    // ignore storage errors
  }
  return structuredClone(DEFAULT_STATE);
}

export async function saveAppState(next: AppState): Promise<AppState> {
  if (window.moyuAPI) {
    return window.moyuAPI.saveState(next);
  }
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

function finalizeActiveAt(state: AppState, endMs: number): AppState {
  if (!state.activeSession) return state;
  const active = state.activeSession;
  const kind = getSessionKind(active);
  const clampedEnd = Math.max(active.start, endMs);
  const durationSec = Math.max(0, (clampedEnd - active.start) / 1000);
  const gross = durationSec * getPerSecondRate(state.settings);
  const earned = kind === 'overtime' ? -gross : gross;

  const nextSessions =
    durationSec >= 1
      ? [
          {
            id: `${active.start}-${Math.random().toString(36).slice(2, 7)}`,
            start: active.start,
            end: clampedEnd,
            tag: active.tag,
            durationSec,
            earned,
            kind,
          },
          ...state.sessions,
        ]
      : state.sessions;

  return {
    ...state,
    activeSession: null,
    sessions: nextSessions,
  };
}

function nextOccurrenceAfter(refMs: number, targetMin: number): number {
  const d = new Date(refMs);
  const h = Math.floor(targetMin / 60);
  const m = targetMin % 60;
  const sameDay = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0).getTime();
  if (sameDay > refMs) return sameDay;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, h, m, 0, 0).getTime();
}

/**
 * Returns the earliest upcoming working->non-working boundary timestamp after `startMs`
 * (either optional lunchStartTime inside the shift, or workEndTime — works for overnight shifts too!).
 */
export function getNextWorkingBoundaryMs(startMs: number, settings: AppSettings): number | null {
  const ws = parseTimeToMinutes(settings.workStartTime || '09:00');
  const we = parseTimeToMinutes(settings.workEndTime || settings.offWorkTime || '18:00');
  if (ws === null || we === null || ws === we) return null;

  const candidates: number[] = [nextOccurrenceAfter(startMs, we)];

  if (settings.lunchEnabled !== false) {
    const ls = parseTimeToMinutes(settings.lunchStartTime || '12:00');
    const le = parseTimeToMinutes(settings.lunchEndTime || '13:30');
    if (ls !== null && le !== null && ls !== le && isMinuteInRange(ls, ws, we)) {
      candidates.push(nextOccurrenceAfter(startMs, ls));
    }
  }

  return Math.min(...candidates);
}

/**
 * If an active slacking session was left running past lunchStartTime or workEndTime
 * (including midnight-crossing night shifts), automatically cap & settle cleanly at that boundary.
 */
export function settleIfCrossedWorkBoundary(state: AppState, nowMs = Date.now()): AppState | null {
  const active = state.activeSession;
  if (!active || getSessionKind(active) === 'overtime') return null;

  const boundaryMs = getNextWorkingBoundaryMs(active.start, state.settings);
  if (boundaryMs === null || nowMs < boundaryMs) return null;
  return finalizeActiveAt(state, boundaryMs);
}

export function startOrStopSlacking(state: AppState, nowMs = Date.now()): AppState {
  if (!state.activeSession) {
    const overtime = isOvertimeNow(nowMs, state.settings);
    return {
      ...state,
      activeSession: {
        start: nowMs,
        tag: overtime ? '加班' : state.settings.currentTag || state.settings.tags[0] || '放空',
        kind: overtime ? 'overtime' : 'slacking',
      },
    };
  }
  return finalizeActiveAt(state, nowMs);
}

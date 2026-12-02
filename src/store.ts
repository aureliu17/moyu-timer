import type { AppSettings, AppState, SlackingSession } from './types';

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
    petScale: 1.0,
    lightingMode: 'auto',
    showMoneyAlways: true,
    soundEnabled: false,
    alwaysOnTop: true,
    bossKey: 'Alt+M',
    coffeePrice: 28,
    offWorkTime: '18:00',
  },
  activeSession: null,
  sessions: [],
  petPosition: null,
};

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

export function computeActiveEarned(state: AppState, nowMs: number): { durationSec: number; earned: number } {
  if (!state.activeSession) return { durationSec: 0, earned: 0 };
  const durationSec = Math.max(0, (nowMs - state.activeSession.start) / 1000);
  const earned = durationSec * getPerSecondRate(state.settings);
  return { durationSec, earned };
}

export function getSessionsForDate(sessions: SlackingSession[], dateKey: string): SlackingSession[] {
  return sessions
    .filter((s) => toDateKey(s.start) === dateKey)
    .sort((a, b) => b.start - a.start);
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
    if (val.earned > 0 || val.durationSec > 0) activeDays++;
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
      return {
        ...DEFAULT_STATE,
        ...parsed,
        settings: { ...DEFAULT_STATE.settings, ...(parsed.settings || {}) },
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

export function startOrStopSlacking(state: AppState, nowMs = Date.now()): AppState {
  if (!state.activeSession) {
    return {
      ...state,
      activeSession: {
        start: nowMs,
        tag: state.settings.currentTag || state.settings.tags[0] || '放空',
      },
    };
  }
  const durationSec = Math.max(0, (nowMs - state.activeSession.start) / 1000);
  const earned = durationSec * getPerSecondRate(state.settings);
  // Ignore accidental < 1 second micro-clicks
  const nextSessions =
    durationSec >= 1
      ? [
          {
            id: `${state.activeSession.start}-${Math.random().toString(36).slice(2, 7)}`,
            start: state.activeSession.start,
            end: nowMs,
            tag: state.activeSession.tag,
            durationSec,
            earned,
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

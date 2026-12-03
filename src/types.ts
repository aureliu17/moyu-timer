export type SalaryMode = 'monthly' | 'daily' | 'hourly';
export type ThemeMode = 'dark' | 'light';
export type CatSkinId = 'apricot' | 'mist' | 'cow' | 'black' | 'peach' | 'matcha';
export type LightingMode = 'auto' | 'sunlit';
export type SessionKind = 'slacking' | 'overtime';

export interface AppSettings {
  salaryMode: SalaryMode;
  salaryAmount: number;
  workDaysPerMonth: number;
  workHoursPerDay: number;
  tags: string[];
  currentTag: string;
  theme: ThemeMode;
  skin: CatSkinId;
  catName?: string;
  petScale: number; // 0.75 .. 1.45
  lightingMode: LightingMode;
  showMoneyAlways: boolean;
  soundEnabled: boolean;
  alwaysOnTop: boolean;
  autoLaunch: boolean;
  bossKey: string;
  coffeePrice: number;
  workStartTime: string; // e.g. "09:00"
  workEndTime: string; // e.g. "18:00" (if < workStartTime, automatically treated as overnight night shift!)
  lunchEnabled: boolean; // optional mid-shift break (can be turned off for night shifts / no-break schedules)
  lunchStartTime: string; // e.g. "12:00"
  lunchEndTime: string; // e.g. "13:30"
  onboardingCompleted?: boolean;
  offWorkTime?: string; // legacy persisted field migrated into workEndTime
}

export interface ActiveSession {
  start: number; // Unix ms
  tag: string;
  kind?: SessionKind;
}

export interface SlackingSession {
  id: string;
  start: number;
  end: number;
  tag: string;
  durationSec: number;
  earned: number;
  kind?: SessionKind;
}

export interface AppState {
  settings: AppSettings;
  activeSession: ActiveSession | null;
  sessions: SlackingSession[];
  petPosition: { x: number; y: number } | null;
}

export interface MoyuAPI {
  isElectron: boolean;
  isTauri?: boolean;
  getState: () => Promise<AppState>;
  saveState: (nextState: AppState) => Promise<AppState>;
  onStateUpdated: (callback: (state: AppState) => void) => () => void;
  onVisibilityChanged: (callback: (visible: boolean) => void) => () => void;
  /** Emitted by Tauri Rust cursor watcher while click-through is enabled (client CSS coords inside pet window) */
  onCursorProbe?: (callback: (pos: { x: number; y: number; inside: boolean }) => void) => () => void;
  toggleCard: () => void;
  closeCard: () => void;
  movePetBy: (dx: number, dy: number) => void;
  endPetDrag: () => void;
  setPetScale: (scale: number, persist?: boolean) => void;
  setIgnoreMouseEvents: (ignore: boolean) => void;
  setBossKeyPaused: (paused: boolean) => void;
  saveShareCard: (
    dataUrl: string,
    defaultFileName: string,
  ) => Promise<{ copied: boolean; savedPath: string | null }>;
  bossHide: () => void;
  quitApp: () => void;
}

declare global {
  interface Window {
    moyuAPI?: MoyuAPI;
  }
}

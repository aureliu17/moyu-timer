export type SalaryMode = 'monthly' | 'daily' | 'hourly';
export type ThemeMode = 'dark' | 'light';
export type CatSkinId = 'apricot' | 'mist' | 'cow' | 'black' | 'peach' | 'matcha';
export type LightingMode = 'auto' | 'sunlit';

export interface AppSettings {
  salaryMode: SalaryMode;
  salaryAmount: number;
  workDaysPerMonth: number;
  workHoursPerDay: number;
  tags: string[];
  currentTag: string;
  theme: ThemeMode;
  skin: CatSkinId;
  petScale: number; // 0.75 .. 1.45
  lightingMode: LightingMode;
  showMoneyAlways: boolean;
  soundEnabled: boolean;
  alwaysOnTop: boolean;
  bossKey: string;
  coffeePrice: number;
  offWorkTime: string; // e.g. "18:00" for clock-out celebration event
}

export interface ActiveSession {
  start: number; // Unix ms
  tag: string;
}

export interface SlackingSession {
  id: string;
  start: number;
  end: number;
  tag: string;
  durationSec: number;
  earned: number;
}

export interface AppState {
  settings: AppSettings;
  activeSession: ActiveSession | null;
  sessions: SlackingSession[];
  petPosition: { x: number; y: number } | null;
}

export interface MoyuAPI {
  isElectron: boolean;
  getState: () => Promise<AppState>;
  saveState: (nextState: AppState) => Promise<AppState>;
  onStateUpdated: (callback: (state: AppState) => void) => () => void;
  onVisibilityChanged: (callback: (visible: boolean) => void) => () => void;
  toggleCard: () => void;
  closeCard: () => void;
  movePetBy: (dx: number, dy: number) => void;
  endPetDrag: () => void;
  setPetScale: (scale: number, persist?: boolean) => void;
  setIgnoreMouseEvents: (ignore: boolean) => void;
  bossHide: () => void;
  quitApp: () => void;
}

declare global {
  interface Window {
    moyuAPI?: MoyuAPI;
  }
}

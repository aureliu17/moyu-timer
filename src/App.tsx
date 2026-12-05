import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { AppState } from './types';
import {
  DEFAULT_STATE,
  loadInitialState,
  saveAppState,
  settleIfCrossedWorkBoundary,
  startOrStopSlacking,
} from './store';
import { playStartFishingSound, playStopFishingSound } from './sound';

// Code-split 3D PetWidget (Three.js + R3F + Drei) from lightweight CalendarLedgerCard!
// The card window now loads ZERO Three.js / WebGL code (~85% smaller JS & much lower RAM!).
const PetWidget = lazy(() => import('./components/PetWidget').then((m) => ({ default: m.PetWidget })));
const CalendarLedgerCard = lazy(() =>
  import('./components/CalendarLedgerCard').then((m) => ({ default: m.CalendarLedgerCard })),
);

function getWindowMode(): 'pet' | 'card' | 'web' {
  const params = new URLSearchParams(window.location.search);
  const w = params.get('window');
  if (w === 'pet' || w === 'card') return w;
  return 'web';
}

export function App() {
  const mode = getWindowMode();
  const [state, setState] = useState<AppState>(DEFAULT_STATE);
  const stateRef = useRef<AppState>(DEFAULT_STATE);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [petVisible, setPetVisible] = useState(true);
  const [webCardOpen, setWebCardOpen] = useState(true);
  const [webBg, setWebBg] = useState<'dark' | 'light'>('light');

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    let mounted = true;
    loadInitialState().then((loaded) => {
      if (mounted) {
        stateRef.current = loaded;
        setState(loaded);
        if (mode === 'web') setWebBg(loaded.settings.theme);
      }
    });
    const unsubState = window.moyuAPI?.onStateUpdated((updated) => {
      stateRef.current = updated;
      setState(updated);
    });
    const unsubVis = window.moyuAPI?.onVisibilityChanged((visible) => {
      setPetVisible(visible);
    });
    const onDocVis = () => {
      if (!window.moyuAPI) setPetVisible(!document.hidden);
    };
    document.addEventListener('visibilitychange', onDocVis);
    return () => {
      mounted = false;
      unsubState?.();
      unsubVis?.();
      document.removeEventListener('visibilitychange', onDocVis);
    };
  }, [mode]);

  // Live 100ms ticker while active (also enforces lunch/off-work auto-settle in web & desktop modes)
  useEffect(() => {
    const interval = state.activeSession ? 100 : 15000;
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      const curr = stateRef.current;
      if (curr.activeSession) {
        const settled = settleIfCrossedWorkBoundary(curr, now);
        if (settled) {
          stateRef.current = settled;
          setState(settled);
          void saveAppState(settled);
        }
      }
    }, interval);
    return () => window.clearInterval(id);
  }, [state.activeSession]);

  const commitState = useCallback((updater: AppState | ((prev: AppState) => AppState)) => {
    setState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      stateRef.current = next;
      void saveAppState(next).then((saved) => {
        if (saved && saved.settings.bossKey !== next.settings.bossKey) {
          stateRef.current = saved;
          setState(saved);
        }
      });
      return next;
    });
  }, []);

  const handleToggleFishing = useCallback(() => {
    const now = Date.now();
    const prev = stateRef.current;
    const wasFishing = Boolean(prev.activeSession);
    const soundEnabled = prev.settings.soundEnabled ?? false;
    if (wasFishing) {
      playStopFishingSound(soundEnabled);
    } else {
      playStartFishingSound(soundEnabled);
    }
    setNowMs(now);
    commitState((curr) => startOrStopSlacking(curr, now));
  }, [commitState]);

  const handleCycleTag = useCallback(() => {
    commitState((prev) => {
      const tags = prev.settings.tags.length > 0 ? prev.settings.tags : ['放空'];
      const current = prev.activeSession?.tag || prev.settings.currentTag || tags[0];
      const idx = tags.indexOf(current);
      const nextTag = tags[(idx + 1) % tags.length];
      return {
        ...prev,
        settings: { ...prev.settings, currentTag: nextTag },
        activeSession:
          prev.activeSession && prev.activeSession.kind !== 'overtime'
            ? { ...prev.activeSession, tag: nextTag }
            : prev.activeSession,
      };
    });
  }, [commitState]);

  const handleToggleShowMoney = useCallback(() => {
    commitState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        showMoneyAlways: !(prev.settings.showMoneyAlways ?? true),
      },
    }));
  }, [commitState]);

  const handleToggleSound = useCallback(() => {
    commitState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        soundEnabled: !(prev.settings.soundEnabled ?? false),
      },
    }));
  }, [commitState]);

  const handleChangeScale = useCallback(
    (scale: number) => {
      commitState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          petScale: scale,
        },
      }));
    },
    [commitState],
  );

  // Mode 1: Native Electron Floating Transparent 3D Desktop Pet Window
  if (mode === 'pet') {
    return (
      <div className="w-full h-full flex items-center justify-center bg-transparent">
        <Suspense fallback={null}>
          <PetWidget
            state={state}
            nowMs={nowMs}
            isVisible={petVisible}
            onToggleFishing={handleToggleFishing}
            onCycleTag={handleCycleTag}
            onToggleCard={() => window.moyuAPI?.toggleCard()}
            onToggleShowMoney={handleToggleShowMoney}
            onToggleSound={handleToggleSound}
            onChangeScale={handleChangeScale}
            onBossHide={() => window.moyuAPI?.bossHide()}
          />
        </Suspense>
      </div>
    );
  }

  // Mode 2: Native Auto-Hide Popover Hand-Journal Window (16px transparent shadow cushion prevents rectangular shadow clipping!)
  if (mode === 'card') {
    return (
      <div className="w-full h-full flex items-center justify-center bg-transparent p-4">
        <Suspense fallback={null}>
          <CalendarLedgerCard
            state={state}
            nowMs={nowMs}
            onUpdateState={commitState}
            onToggleFishing={handleToggleFishing}
            onClose={() => window.moyuAPI?.closeCard()}
          />
        </Suspense>
      </div>
    );
  }

  // Mode 3: Browser Preview Mode (warm cozy desktop backdrop for instant visual verification!)
  const bgStyle =
    webBg === 'dark'
      ? 'radial-gradient(circle at 22% 24%, rgba(230,132,67,0.16), transparent 46%), radial-gradient(circle at 80% 76%, rgba(110,194,189,0.14), transparent 48%), linear-gradient(145deg, #1b1613 0%, #241d19 52%, #181310 100%)'
      : 'radial-gradient(circle at 22% 24%, rgba(246,192,155,0.34), transparent 48%), radial-gradient(circle at 82% 76%, rgba(168,225,220,0.34), transparent 50%), linear-gradient(145deg, #f3ede2 0%, #f9f4eb 55%, #eee7db 100%)';

  return (
    <div
      className="w-full h-full relative flex items-center justify-center gap-2 p-6 transition-all duration-500"
      style={{ background: bgStyle }}
      onClick={() => {
        if (webCardOpen) setWebCardOpen(false);
      }}
    >
      <div
        className="absolute top-4 left-5 flex items-center gap-2 text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => {
            const nextTheme = webBg === 'dark' ? 'light' : 'dark';
            setWebBg(nextTheme);
            commitState((prev) => ({ ...prev, settings: { ...prev.settings, theme: nextTheme } }));
          }}
          className={`${
            webBg === 'dark' ? 'glass-dark' : 'glass-light'
          } px-3 py-1.5 rounded-full cursor-pointer transition hover:scale-105`}
        >
          切换纸色预览：{webBg === 'dark' ? '可可夜读' : '奶油手账'}
        </button>
      </div>

      <div
        onClick={(e) => e.stopPropagation()}
        className={`transition-all duration-300 ease-out ${
          webCardOpen
            ? 'opacity-100 translate-x-0 scale-100'
            : 'opacity-0 translate-x-4 scale-95 pointer-events-none'
        }`}
      >
        <Suspense fallback={null}>
          <CalendarLedgerCard
            state={state}
            nowMs={nowMs}
            onUpdateState={commitState}
            onToggleFishing={handleToggleFishing}
            onClose={() => setWebCardOpen(false)}
          />
        </Suspense>
      </div>

      <div onClick={(e) => e.stopPropagation()} className="-ml-3">
        <Suspense fallback={null}>
          <PetWidget
            state={state}
            nowMs={nowMs}
            isVisible={petVisible}
            onToggleFishing={handleToggleFishing}
            onCycleTag={handleCycleTag}
            onToggleCard={() => setWebCardOpen((v) => !v)}
            onToggleShowMoney={handleToggleShowMoney}
            onToggleSound={handleToggleSound}
            onChangeScale={handleChangeScale}
          />
        </Suspense>
      </div>
    </div>
  );
}

export default App;

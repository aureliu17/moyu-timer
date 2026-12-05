import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, Eye, EyeOff, MoveDiagonal2, Pause, Play, Tag, Volume2, VolumeX } from 'lucide-react';
import type { AppState } from '../types';
import {
  computeActiveEarned,
  computeTodayNetSlackingSec,
  getSessionKind,
  getSessionsForDate,
  toDateKey,
} from '../store';
import {
  getHarvestFishCount,
  MoyuPetScene,
  type PetHitTestFn,
  type PetMode,
  type PetTriggerEventFn,
} from './MoyuPetScene';
import { playNewFishSound, playPetHeadSound, playPokeTankSound } from '../sound';

interface PetWidgetProps {
  state: AppState;
  nowMs: number;
  isVisible?: boolean;
  onToggleFishing: () => void;
  onCycleTag: () => void;
  onToggleCard: () => void;
  onToggleShowMoney: () => void;
  onToggleSound: () => void;
  onChangeScale: (scale: number) => void;
  onBossHide?: () => void;
}

interface FloatingReaction {
  id: number;
  text: string;
  position: 'head' | 'tank';
}

function clampScale(s: number): number {
  return Math.round(Math.max(0.75, Math.min(1.45, s)) * 100) / 100;
}

export const PetWidget: React.FC<PetWidgetProps> = ({
  state,
  nowMs,
  isVisible = true,
  onToggleFishing,
  onCycleTag,
  onToggleCard,
  onToggleShowMoney,
  onToggleSound,
  onChangeScale,
}) => {
  const petMode: PetMode = state.activeSession ? getSessionKind(state.activeSession) : 'idle';
  const isActive = petMode !== 'idle';
  const isOvertime = petMode === 'overtime';
  const isDark = state.settings.theme === 'dark';
  const showMoneyAlways = state.settings.showMoneyAlways ?? true;
  const soundEnabled = state.settings.soundEnabled ?? false;
  const lightingMode = state.settings.lightingMode ?? 'auto';
  const savedScale = clampScale(state.settings.petScale ?? 1.0);

  const [hovered, setHovered] = useState(false);
  const hoveredRef = useRef(false);
  const [liveScale, setLiveScale] = useState<number | null>(null);
  const [reaction, setReaction] = useState<FloatingReaction | null>(null);

  const scale = liveScale ?? savedScale;
  const isResizing = liveScale !== null;

  const reactionTimerRef = useRef<number | null>(null);
  const reactionIdRef = useRef(0);
  const hoverOnTimerRef = useRef<number | null>(null);
  const hoverOffTimerRef = useRef<number | null>(null);

  // Records timestamp of last completed window drag so R3F ignores post-drag mouseup click
  const wasDraggedRef = useRef<number>(0);
  const isDraggingRef = useRef<boolean>(false);
  const lastIgnoreMouseRef = useRef<boolean | null>(null);

  // Ultra-fast 3D silhouette hit-tester & imperative event hooks populated by MoyuPetScene
  const hitTestRef = useRef<PetHitTestFn | null>(null);
  const triggerEventRef = useRef<PetTriggerEventFn | null>(null);
  const stateMinutesRef = useRef<number>(0);

  // Event tracking refs (hydration-safe, zero React re-render spam)
  const mountedAtRef = useRef<number>(Date.now());
  const stateStartMsRef = useRef<number>(Date.now());
  const pokeTimesRef = useRef<number[]>([]);

  // Window-level drag/resize listener cleanup
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const todayKey = toDateKey(nowMs);
  const todayCompleted = getSessionsForDate(state.sessions, todayKey).reduce((acc, s) => acc + s.earned, 0);
  const { earned: activeEarned } = computeActiveEarned(state, nowMs);
  const todayTotal = todayCompleted + activeEarned;
  const isNegativeTotal = todayTotal < -0.004 || (isOvertime && todayTotal <= 0.004);
  const activeTag = state.activeSession?.tag || state.settings.currentTag || '放空';

  // Fishbowl harvest driven by today's NET slacking duration (20m -> 2nd fish, 45m -> 3rd fish; overtime silently deducts!)
  const netSlackingSec = computeTodayNetSlackingSec(state, nowMs);
  const harvestCount = getHarvestFishCount(netSlackingSec);

  useEffect(() => {
    hoveredRef.current = hovered;
  }, [hovered]);

  const updateIgnoreMouse = useCallback((ignore: boolean) => {
    if (lastIgnoreMouseRef.current === ignore) return;
    lastIgnoreMouseRef.current = ignore;
    window.moyuAPI?.setIgnoreMouseEvents(ignore);
  }, []);

  const evaluateHitAt = useCallback(
    (clientX: number, clientY: number) => {
      if (isDraggingRef.current) {
        updateIgnoreMouse(false);
        return;
      }

      const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
      const onUiButton = Boolean(el?.closest('[data-interactive-ui="true"]'));
      const on3DModel = Boolean(hitTestRef.current?.(clientX, clientY));
      const isHit = onUiButton || on3DModel;

      // Empty transparent pixels immediately pass ALL clicks straight through to apps/desktop underneath!
      updateIgnoreMouse(!isHit);

      if (isHit) {
        if (hoverOffTimerRef.current !== null) {
          window.clearTimeout(hoverOffTimerRef.current);
          hoverOffTimerRef.current = null;
        }
        if (!hoveredRef.current && hoverOnTimerRef.current === null) {
          // Gentle 160ms dwell before showing hover controls so quick cat clicks never flash buttons
          hoverOnTimerRef.current = window.setTimeout(() => {
            setHovered(true);
            hoverOnTimerRef.current = null;
          }, 160);
        }
      } else {
        if (hoverOnTimerRef.current !== null) {
          window.clearTimeout(hoverOnTimerRef.current);
          hoverOnTimerRef.current = null;
        }
        if (hoveredRef.current && hoverOffTimerRef.current === null) {
          hoverOffTimerRef.current = window.setTimeout(() => {
            setHovered(false);
            hoverOffTimerRef.current = null;
          }, 480);
        }
      }
    },
    [updateIgnoreMouse],
  );

  // Dynamic per-pixel click-through driven by forwarded mousemove events in Electron
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      evaluateHitAt(e.clientX, e.clientY);
    };
    const onMouseLeave = () => {
      if (isDraggingRef.current) return;
      updateIgnoreMouse(true);
      if (hoverOnTimerRef.current !== null) {
        window.clearTimeout(hoverOnTimerRef.current);
        hoverOnTimerRef.current = null;
      }
      if (hoverOffTimerRef.current !== null) {
        window.clearTimeout(hoverOffTimerRef.current);
        hoverOffTimerRef.current = null;
      }
      setHovered(false);
    };

    window.addEventListener('mousemove', onMouseMove, { passive: true });
    // In Tauri, setIgnoreMouseEvents(true) triggers a synthetic OS WM_MOUSELEAVE even while the
    // cursor is still inside the window crossing a transparent gap toward the top hover buttons.
    // Let Rust's authoritative `onCursorProbe` (`inside: false`) handle real window exit instead!
    const useDomMouseLeave = !window.moyuAPI?.isTauri;
    if (useDomMouseLeave) {
      document.documentElement.addEventListener('mouseleave', onMouseLeave);
    }
    // Tauri v2 cross-platform cursor probe (drives exact pixel hit-testing even while click-through is ON!)
    const unsubProbe = window.moyuAPI?.onCursorProbe?.(({ x, y, inside }) => {
      if (isDraggingRef.current) return;
      if (inside) {
        evaluateHitAt(x, y);
      } else {
        onMouseLeave();
      }
    });
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      if (useDomMouseLeave) {
        document.documentElement.removeEventListener('mouseleave', onMouseLeave);
      }
      unsubProbe?.();
    };
  }, [evaluateHitAt, updateIgnoreMouse]);

  const showReaction = useCallback((text: string, position: 'head' | 'tank', durationMs = 1150) => {
    reactionIdRef.current += 1;
    setReaction({ id: reactionIdRef.current, text, position });
    if (reactionTimerRef.current !== null) {
      window.clearTimeout(reactionTimerRef.current);
    }
    reactionTimerRef.current = window.setTimeout(() => {
      setReaction(null);
      reactionTimerRef.current = null;
    }, durationMs);
  }, []);

  // Reset continuous mode duration counter whenever mode switches
  useEffect(() => {
    stateStartMsRef.current = state.activeSession?.start ?? Date.now();
  }, [petMode, state.activeSession?.start]);

  // Keep continuous mode duration updated imperatively for MoyuPetScene (0 React re-renders)
  useEffect(() => {
    const startMs = state.activeSession?.start ?? stateStartMsRef.current;
    stateMinutesRef.current = Math.max(0, (nowMs - startMs) / 60000);
  }, [nowMs, state.activeSession?.start]);

  // Pure 3D harvest reaction on unlocking a new fish (20m / 45m) & completely silent fish shrink on overtime deduction!
  const prevHarvestRef = useRef<number>(harvestCount);
  useEffect(() => {
    if (harvestCount > prevHarvestRef.current && Date.now() - mountedAtRef.current > 1500) {
      playNewFishSound(soundEnabled);
      triggerEventRef.current?.('event_new_fish_cheer');
    }
    prevHarvestRef.current = harvestCount;
  }, [harvestCount, soundEnabled]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      if (reactionTimerRef.current !== null) window.clearTimeout(reactionTimerRef.current);
      if (hoverOnTimerRef.current !== null) window.clearTimeout(hoverOnTimerRef.current);
      if (hoverOffTimerRef.current !== null) window.clearTimeout(hoverOffTimerRef.current);
    };
  }, []);

  // Drag anywhere on the 3D cat/bowl to reposition the floating pet window
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, [data-resize-handle="true"]')) return;

    dragCleanupRef.current?.();
    isDraggingRef.current = true;
    updateIgnoreMouse(false);

    const startScreenX = e.screenX;
    const startScreenY = e.screenY;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const dragStartMs = Date.now();
    let lastX = startScreenX;
    let lastY = startScreenY;
    let lastClientX = startClientX;
    let lastClientY = startClientY;
    let totalTravel = 0;
    let moved = false;

    const onWindowPointerMove = (ev: PointerEvent) => {
      const dist = Math.max(
        Math.hypot(ev.screenX - startScreenX, ev.screenY - startScreenY),
        Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY),
      );
      if (!moved && dist > 5) {
        moved = true;
      }
      if (moved) {
        wasDraggedRef.current = Date.now();
        const stepDist = Math.max(
          Math.hypot(ev.screenX - lastX, ev.screenY - lastY),
          Math.hypot(ev.clientX - lastClientX, ev.clientY - lastClientY),
        );
        totalTravel += stepDist;
        if (window.moyuAPI) {
          const dx = ev.screenX - lastX;
          const dy = ev.screenY - lastY;
          if (dx !== 0 || dy !== 0) {
            window.moyuAPI.movePetBy(dx, dy);
          }
        }
      }
      lastX = ev.screenX;
      lastY = ev.screenY;
      lastClientX = ev.clientX;
      lastClientY = ev.clientY;
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onWindowPointerMove, true);
      window.removeEventListener('pointerup', onWindowPointerUp, true);
      window.removeEventListener('pointercancel', onWindowPointerUp, true);
      dragCleanupRef.current = null;
    };

    const onWindowPointerUp = (ev: PointerEvent) => {
      cleanup();
      isDraggingRef.current = false;
      if (moved) {
        wasDraggedRef.current = Date.now();
        window.moyuAPI?.endPetDrag();
        // Playful fast shake-drag triggers cute dizzy head-shake recovery!
        if (totalTravel > 360 && Date.now() - dragStartMs < 1500) {
          triggerEventRef.current?.('event_dizzy_recover');
        }
      }
      evaluateHitAt(ev.clientX, ev.clientY);
    };

    window.addEventListener('pointermove', onWindowPointerMove, true);
    window.addEventListener('pointerup', onWindowPointerUp, true);
    window.addEventListener('pointercancel', onWindowPointerUp, true);
    dragCleanupRef.current = cleanup;
  };

  // Drag the subtle corner handle (visible only on hover!) to smoothly resize the 3D pet
  const handleResizePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (e.button !== 0) return;

    dragCleanupRef.current?.();
    isDraggingRef.current = true;
    updateIgnoreMouse(false);

    const useClient = !window.moyuAPI;
    const startX = useClient ? e.clientX : e.screenX;
    const startY = useClient ? e.clientY : e.screenY;
    const startScale = scale;
    let current = startScale;
    setLiveScale(startScale);

    const onMove = (ev: PointerEvent) => {
      const curX = useClient ? ev.clientX : ev.screenX;
      const curY = useClient ? ev.clientY : ev.screenY;
      const delta = (curX - startX + (curY - startY)) / 240;
      const next = clampScale(startScale + delta);
      if (Math.abs(next - current) >= 0.01) {
        current = next;
        setLiveScale(next);
        window.moyuAPI?.setPetScale(next, false);
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      dragCleanupRef.current = null;
    };

    const onUp = (ev: PointerEvent) => {
      cleanup();
      isDraggingRef.current = false;
      wasDraggedRef.current = Date.now();
      setLiveScale(null);
      window.moyuAPI?.setPetScale(current, true);
      onChangeScale(current);
      evaluateHitAt(ev.clientX, ev.clientY);
    };

    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    dragCleanupRef.current = cleanup;
  };

  // Ctrl + Mouse Wheel over the cat also zooms smoothly in ±5% steps!
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.05 : -0.05;
    const next = clampScale(scale + step);
    if (Math.abs(next - scale) >= 0.01) {
      window.moyuAPI?.setPetScale(next, true);
      onChangeScale(next);
      showReaction(`${Math.round(next * 100)}%`, 'tank', 800);
    }
  };

  const handleCatClick = useCallback(() => {
    onToggleFishing();
  }, [onToggleFishing]);

  const handlePokeTank = useCallback(() => {
    const now = Date.now();
    pokeTimesRef.current = [...pokeTimesRef.current.filter((ts) => now - ts < 2200), now];
    if (pokeTimesRef.current.length >= 3) {
      // 3x rapid pokes -> Fish Frenzy Party!
      pokeTimesRef.current = [];
      playNewFishSound(soundEnabled);
      triggerEventRef.current?.('event_fish_frenzy');
      showReaction('🫧🫧', 'tank', 1400);
    } else {
      playPokeTankSound(soundEnabled);
      showReaction('🫧', 'tank', 950);
    }
  }, [soundEnabled, showReaction]);

  const handlePetHead = useCallback(() => {
    playPetHeadSound(soundEnabled);
    showReaction('♡', 'head', 1800);
  }, [soundEnabled, showReaction]);

  const glassClass = isDark ? 'glass-dark' : 'glass-light';
  const subText = isDark ? 'text-[#b8a596]' : 'text-[#8c7766]';
  const negativeMoneyText = isDark ? 'text-[#f092a0]' : 'text-[#c24d61]';

  const boxW = Math.round(224 * scale);
  const boxH = Math.round(236 * scale);
  const canvasW = Math.round(220 * scale);
  const canvasH = Math.round(196 * scale);

  return (
    <div
      className="relative flex flex-col items-center justify-between pt-1 pb-3 select-none"
      style={{ width: `${boxW}px`, height: `${boxH}px` }}
      onPointerDown={handlePointerDown}
      onWheel={handleWheel}
      onContextMenu={(e) => {
        e.preventDefault();
        onToggleCard();
      }}
    >
      {/* Top hover micro-controls (quietly hidden until hovering cat/bowl; empty gaps remain click-through!) */}
      <div
        className={`absolute top-2 inset-x-2.5 z-20 flex items-center justify-between gap-1 transition-all duration-200 pointer-events-none ${
          hovered || isResizing ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-1'
        }`}
      >
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            data-interactive-ui="true"
            aria-label={isOvertime ? '停止加班' : isActive ? '暂停摸鱼' : '开始摸鱼'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFishing();
            }}
            className={`${glassClass} ${
              hovered || isResizing ? 'pointer-events-auto' : 'pointer-events-none'
            } px-2 py-1 rounded-full text-[10.5px] flex items-center gap-1 cursor-pointer transition hover:scale-105 shrink-0`}
          >
            {isOvertime ? (
              <Pause className="w-2.5 h-2.5 text-[#d65d72]" />
            ) : isActive ? (
              <Pause className="w-2.5 h-2.5 text-[#e68443]" />
            ) : (
              <Play className="w-2.5 h-2.5 text-[#55aba5]" />
            )}
            <span>{isOvertime ? '加班' : isActive ? '偷摸' : '打盹'}</span>
          </button>

          {!isOvertime && (
            <button
              type="button"
              data-interactive-ui="true"
              aria-label="切换姿势标签"
              onClick={(e) => {
                e.stopPropagation();
                onCycleTag();
              }}
              className={`${glassClass} ${
                hovered || isResizing ? 'pointer-events-auto' : 'pointer-events-none'
              } px-2 py-1 rounded-full text-[10.5px] ${subText} flex items-center gap-1 cursor-pointer transition hover:scale-105 min-w-0`}
            >
              <Tag className="w-2.5 h-2.5 opacity-75 shrink-0" />
              <span className="max-w-[46px] truncate">{activeTag}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-interactive-ui="true"
            aria-label={soundEnabled ? '静音' : '开启音效'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleSound();
            }}
            className={`${glassClass} ${
              hovered || isResizing ? 'pointer-events-auto' : 'pointer-events-none'
            } p-1.5 rounded-full cursor-pointer transition hover:scale-105`}
          >
            {soundEnabled ? <Volume2 className="w-3 h-3 text-[#55aba5]" /> : <VolumeX className="w-3 h-3 opacity-70" />}
          </button>
          <button
            type="button"
            data-interactive-ui="true"
            aria-label={showMoneyAlways ? '隐藏金额' : '显示金额'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleShowMoney();
            }}
            className={`${glassClass} ${
              hovered || isResizing ? 'pointer-events-auto' : 'pointer-events-none'
            } p-1.5 rounded-full cursor-pointer transition hover:scale-105`}
          >
            {showMoneyAlways ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 text-[#e68443]" />}
          </button>
          <button
            type="button"
            data-interactive-ui="true"
            aria-label="摸鱼手账"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCard();
            }}
            className={`${glassClass} ${
              hovered || isResizing ? 'pointer-events-auto' : 'pointer-events-none'
            } p-1.5 rounded-full cursor-pointer transition hover:scale-105`}
          >
            <CalendarDays className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* 3D Interactive Healing Cat + Frosted Fishbowl (zero intrusive OS hover tooltip!) */}
      <div className="relative" style={{ width: `${canvasW}px`, height: `${canvasH}px` }}>
        {reaction && (
          <div
            key={reaction.id}
            className={`pointer-events-none absolute z-20 animate-bounce ${
              reaction.position === 'head'
                ? 'top-9 right-9 text-rose-400 text-base font-bold drop-shadow-[0_2px_6px_rgba(244,63,94,0.45)]'
                : 'bottom-10 left-9 text-[#55aba5] text-xs font-semibold px-2 py-0.5 rounded-full ' + glassClass
            }`}
          >
            {reaction.text}
          </div>
        )}

        <MoyuPetScene
          petMode={petMode}
          skin={state.settings.skin || 'apricot'}
          harvestCount={harvestCount}
          lightingMode={lightingMode}
          isVisible={isVisible}
          wasDraggedRef={wasDraggedRef}
          hitTestRef={hitTestRef}
          triggerEventRef={triggerEventRef}
          stateMinutesRef={stateMinutesRef}
          onCatClick={handleCatClick}
          onPokeTank={handlePokeTank}
          onPetHead={handlePetHead}
        />
      </div>

      {/* Compact Warm Ceramic Money Pill */}
      <div
        className={`relative z-20 -mt-2 flex items-center justify-center transition-all duration-200 pointer-events-none ${
          showMoneyAlways || hovered || isResizing ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1'
        }`}
      >
        <button
          type="button"
          data-interactive-ui="true"
          aria-label="摸鱼手账"
          onClick={(e) => {
            e.stopPropagation();
            onToggleCard();
          }}
          className={`${glassClass} ${
            showMoneyAlways || hovered || isResizing ? 'pointer-events-auto' : 'pointer-events-none'
          } px-2.5 py-1 rounded-full flex items-center gap-1.5 cursor-pointer transition-transform duration-200 hover:scale-[1.04] active:scale-95`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 transition-all ${
              isOvertime
                ? 'bg-[#d65d72] shadow-[0_0_8px_rgba(214,93,114,0.85)] animate-pulse'
                : isActive
                  ? 'bg-[#e68443] shadow-[0_0_8px_rgba(230,132,67,0.9)] animate-pulse'
                  : isDark
                    ? 'bg-[#8c7766]/70'
                    : 'bg-[#b5a394]/80'
            }`}
          />
          <span
            className={`flex items-baseline gap-0.5 leading-none whitespace-nowrap ${
              isNegativeTotal ? negativeMoneyText : ''
            }`}
          >
            <span className={`text-[10px] ${isNegativeTotal ? negativeMoneyText : subText}`}>
              {isNegativeTotal ? '-¥' : '¥'}
            </span>
            <span className="text-[13px] font-semibold tracking-tight tabular">
              {Math.abs(todayTotal).toFixed(2)}
            </span>
          </span>
        </button>
      </div>

      {/* Subtle Drag-Resize Corner Grip (appears ONLY on hover; 100% hidden & click-through otherwise!) */}
      <div
        className={`absolute bottom-2.5 right-2.5 z-20 flex items-center gap-1 transition-opacity duration-200 pointer-events-none ${
          hovered || isResizing ? 'opacity-95' : 'opacity-0'
        }`}
      >
        {isResizing && (
          <span className={`${glassClass} px-1.5 py-0.5 rounded-full text-[10px] font-medium tabular`}>
            {Math.round(scale * 100)}%
          </span>
        )}
        <button
          type="button"
          data-interactive-ui="true"
          data-resize-handle="true"
          aria-label="缩放大小"
          onPointerDown={handleResizePointerDown}
          className={`${glassClass} ${
            hovered || isResizing ? 'pointer-events-auto' : 'pointer-events-none'
          } p-1 rounded-full cursor-nwse-resize transition hover:scale-110`}
        >
          <MoveDiagonal2 className={`w-3 h-3 ${subText}`} />
        </button>
      </div>
    </div>
  );
};

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

type Segment = 'hour' | 'minute';

function splitHM(value: string): [number, number] {
  const [hs, ms] = (value || '09:00').split(':');
  const h = Number(hs);
  const m = Number(ms);
  return [
    Number.isInteger(h) && h >= 0 && h <= 23 ? h : 9,
    Number.isInteger(m) && m >= 0 && m <= 59 ? m : 0,
  ];
}

function formatHM(h: number, m: number): string {
  const hh = ((h % 24) + 24) % 24;
  const mm = ((m % 60) + 60) % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

interface TimePickerPillProps {
  value: string;
  onChange: (next: string) => void;
  ariaLabel: string;
  isDark: boolean;
}

/**
 * Apple HIG / Adobe React Aria TimeField segmented time input:
 * - Zero popups: Hour & Minute are individually focusable spinbutton segments.
 * - Direct numeric typing with smart auto-advance (e.g. typing "1830" or "930").
 * - ArrowUp/Down, focused wheel scroll, and compact macOS-style stepper (Shift accelerates).
 */
export const TimePickerPill: React.FC<TimePickerPillProps> = ({
  value,
  onChange,
  ariaLabel,
  isDark,
}) => {
  const [hour, minute] = splitHM(value);
  const hmRef = useRef<[number, number]>([hour, minute]);
  hmRef.current = [hour, minute];
  const [activeSeg, setActiveSeg] = useState<Segment | null>(null);
  const lastSegRef = useRef<Segment>('hour');
  const containerRef = useRef<HTMLDivElement>(null);
  const hourRef = useRef<HTMLSpanElement>(null);
  const minRef = useRef<HTMLSpanElement>(null);

  // Per-segment numeric type-ahead buffer (cleared on segment switch, blur, or brief pause)
  const bufRef = useRef<{ seg: Segment; digit: number; ts: number } | null>(null);

  const commit = useCallback(
    (nextH: number, nextM: number) => {
      const hh = ((nextH % 24) + 24) % 24;
      const mm = ((nextM % 60) + 60) % 60;
      hmRef.current = [hh, mm];
      const formatted = formatHM(hh, mm);
      if (formatted !== value) onChange(formatted);
    },
    [value, onChange],
  );

  const focusSegment = useCallback((seg: Segment) => {
    bufRef.current = null;
    lastSegRef.current = seg;
    if (seg === 'hour') hourRef.current?.focus();
    else minRef.current?.focus();
  }, []);

  const stepSegment = useCallback(
    (seg: Segment, dir: 1 | -1, accelerated: boolean) => {
      bufRef.current = null;
      const [curH, curM] = hmRef.current;
      if (seg === 'hour') {
        const delta = accelerated ? 3 : 1;
        commit(curH + dir * delta, curM);
      } else {
        const delta = accelerated ? 15 : 5;
        const nextTotal = ((curM + dir * delta) % 60 + 60) % 60;
        // Snap neatly to step grid when stepping
        const snapped =
          dir > 0
            ? curM % delta === 0
              ? nextTotal
              : (Math.ceil(curM / delta) * delta) % 60
            : curM % delta === 0
              ? nextTotal
              : (Math.floor(curM / delta) * delta + 60) % 60;
        commit(curH, snapped);
      }
    },
    [commit],
  );

  // Wheel adjusts ONLY while a segment is focused so normal Settings page scrolling is never hijacked
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !activeSeg) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const dir: 1 | -1 = e.deltaY < 0 ? 1 : -1;
      stepSegment(activeSeg, dir, e.shiftKey);
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [activeSeg, stepSegment]);

  const handleSegmentKeyDown = (seg: Segment, e: React.KeyboardEvent<HTMLSpanElement>) => {
    const [curH, curM] = hmRef.current;

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (seg === 'minute' && !e.shiftKey) {
        bufRef.current = null;
        commit(curH, curM + 1);
      } else {
        stepSegment(seg, 1, e.shiftKey);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (seg === 'minute' && !e.shiftKey) {
        bufRef.current = null;
        commit(curH, curM - 1);
      } else {
        stepSegment(seg, -1, e.shiftKey);
      }
      return;
    }

    if (e.key === 'ArrowRight' || e.key === ':') {
      if (seg === 'hour') {
        e.preventDefault();
        focusSegment('minute');
      }
      return;
    }

    if (e.key === 'ArrowLeft') {
      if (seg === 'minute') {
        e.preventDefault();
        focusSegment('hour');
      }
      return;
    }

    if (e.key === 'Backspace') {
      e.preventDefault();
      bufRef.current = null;
      if (seg === 'hour') {
        commit(0, curM);
      } else if (curM !== 0) {
        commit(curH, 0);
      } else {
        focusSegment('hour');
      }
      return;
    }

    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault();
      bufRef.current = null;
      (e.currentTarget as HTMLElement).blur();
      return;
    }

    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      const d = Number(e.key);
      const now = Date.now();
      const prev =
        bufRef.current && bufRef.current.seg === seg && now - bufRef.current.ts < 1000
          ? bufRef.current.digit
          : null;

      if (seg === 'hour') {
        if (prev !== null) {
          const combined = prev * 10 + d;
          bufRef.current = null;
          if (combined <= 23) {
            commit(combined, curM);
            focusSegment('minute');
          } else {
            commit(d, curM);
            if (d >= 3) focusSegment('minute');
            else bufRef.current = { seg: 'hour', digit: d, ts: now };
          }
        } else {
          commit(d, curM);
          if (d >= 3) {
            bufRef.current = null;
            focusSegment('minute');
          } else {
            bufRef.current = { seg: 'hour', digit: d, ts: now };
          }
        }
      } else {
        if (prev !== null) {
          const combined = prev * 10 + d;
          bufRef.current = null;
          if (combined <= 59) {
            commit(curH, combined);
          } else {
            commit(curH, d);
            if (d <= 5) bufRef.current = { seg: 'minute', digit: d, ts: now };
          }
        } else {
          commit(curH, d);
          if (d >= 6) {
            bufRef.current = null;
          } else {
            bufRef.current = { seg: 'minute', digit: d, ts: now };
          }
        }
      }
    }
  };

  const handleStepperClick = (dir: 1 | -1, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const targetSeg = activeSeg ?? lastSegRef.current;
    if (!activeSeg) {
      focusSegment(targetSeg);
    }
    stepSegment(targetSeg, dir, e.shiftKey);
  };

  const isFocused = activeSeg !== null;

  const pillClass = isDark
    ? isFocused
      ? 'bg-[#362b24] border-[#f09e5b] text-[#fff6ea] ring-2 ring-[#e68846]/25'
      : 'bg-[#2c241f] border-[#4b3d35] text-[#f7efe4] hover:border-[#6e594c]'
    : isFocused
      ? 'bg-[#fffcf7] border-[#e68443] text-[#3f3027] ring-2 ring-[#e68443]/20'
      : 'bg-[#fffcf7] border-[#e2d2be] text-[#3f3027] hover:border-[#d4bca0]';

  const segActiveClass = isDark
    ? 'bg-[#e68846]/35 text-[#ffd9b5]'
    : 'bg-[#f8dec1] text-[#9b4812]';

  const segIdleClass = isDark
    ? 'hover:bg-[#3f332c]'
    : 'hover:bg-[#f3e8d8]';

  const stepperDivider = isDark ? 'border-[#463931]' : 'border-[#eadcc9]';
  const stepperHover = isDark ? 'hover:bg-[#463830] text-[#c7b5a5]' : 'hover:bg-[#f2e6d5] text-[#8c7766]';

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label={ariaLabel}
      onClick={(e) => {
        if (e.target === containerRef.current) focusSegment('hour');
      }}
      className={`group/tp inline-flex items-center rounded-[10px] border transition select-none ${pillClass}`}
    >
      <div className="inline-flex items-center px-1.5 py-0.5 text-[11.5px] font-medium tabular leading-none">
        <span
          ref={hourRef}
          role="spinbutton"
          tabIndex={0}
          aria-label={`${ariaLabel}小时`}
          aria-valuemin={0}
          aria-valuemax={23}
          aria-valuenow={hour}
          onFocus={() => {
            bufRef.current = null;
            lastSegRef.current = 'hour';
            setActiveSeg('hour');
          }}
          onBlur={() => {
            bufRef.current = null;
            setActiveSeg((prev) => (prev === 'hour' ? null : prev));
          }}
          onKeyDown={(e) => handleSegmentKeyDown('hour', e)}
          className={`px-1 py-0.5 rounded-[5px] outline-none cursor-text transition-colors ${
            activeSeg === 'hour' ? segActiveClass : segIdleClass
          }`}
        >
          {String(hour).padStart(2, '0')}
        </span>

        <span className="opacity-55 px-[1px] pointer-events-none">:</span>

        <span
          ref={minRef}
          role="spinbutton"
          tabIndex={0}
          aria-label={`${ariaLabel}分钟`}
          aria-valuemin={0}
          aria-valuemax={59}
          aria-valuenow={minute}
          onFocus={() => {
            bufRef.current = null;
            lastSegRef.current = 'minute';
            setActiveSeg('minute');
          }}
          onBlur={() => {
            bufRef.current = null;
            setActiveSeg((prev) => (prev === 'minute' ? null : prev));
          }}
          onKeyDown={(e) => handleSegmentKeyDown('minute', e)}
          className={`px-1 py-0.5 rounded-[5px] outline-none cursor-text transition-colors ${
            activeSeg === 'minute' ? segActiveClass : segIdleClass
          }`}
        >
          {String(minute).padStart(2, '0')}
        </span>
      </div>

      {/* Compact macOS-style adjacent stepper (does not steal segment focus!) */}
      <div
        className={`flex flex-col border-l ${stepperDivider} transition-opacity ${
          isFocused ? 'opacity-100' : 'opacity-55 group-hover/tp:opacity-100'
        }`}
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label={`${ariaLabel}增加`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => handleStepperClick(1, e)}
          className={`px-1 h-[12px] flex items-center justify-center rounded-tr-[9px] cursor-pointer transition-colors ${stepperHover}`}
        >
          <ChevronUp className="w-2.5 h-2.5 stroke-[2.5]" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label={`${ariaLabel}减少`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => handleStepperClick(-1, e)}
          className={`px-1 h-[12px] flex items-center justify-center rounded-br-[9px] cursor-pointer transition-colors ${stepperHover}`}
        >
          <ChevronDown className="w-2.5 h-2.5 stroke-[2.5]" />
        </button>
      </div>
    </div>
  );
};

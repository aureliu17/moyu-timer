import React, { useEffect, useRef, useState } from 'react';

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTE_CHIPS = ['00', '15', '30', '45'];

/**
 * Parses flexible user time input such as "9", "930", "09:30", "18：15", "18.45".
 */
export function parseFlexibleTime(raw: string): string | null {
  const cleaned = raw.trim().replace(/[：.。]/g, ':').replace(/\s+/g, '');
  if (!cleaned) return null;

  let h = NaN;
  let m = NaN;

  if (cleaned.includes(':')) {
    const [hs, ms] = cleaned.split(':');
    if (hs === '' || ms === undefined) return null;
    h = Number(hs);
    m = ms === '' ? 0 : Number(ms);
  } else if (/^\d{1,2}$/.test(cleaned)) {
    h = Number(cleaned);
    m = 0;
  } else if (/^\d{3}$/.test(cleaned)) {
    h = Number(cleaned.slice(0, 1));
    m = Number(cleaned.slice(1));
  } else if (/^\d{4}$/.test(cleaned)) {
    h = Number(cleaned.slice(0, 2));
    m = Number(cleaned.slice(2));
  } else {
    return null;
  }

  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function stepMinutes(value: string, deltaMin: number): string {
  const parsed = parseFlexibleTime(value) || '09:00';
  const [h, m] = parsed.split(':').map(Number);
  const total = (((h * 60 + m + deltaMin) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

interface TimePickerPillProps {
  value: string;
  onChange: (next: string) => void;
  ariaLabel: string;
  isDark: boolean;
  popoverAlign?: 'center' | 'right';
}

export const TimePickerPill: React.FC<TimePickerPillProps> = ({
  value,
  onChange,
  ariaLabel,
  isDark,
  popoverAlign = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  const commitDraft = (text: string) => {
    const normalized = parseFlexibleTime(text);
    if (normalized) {
      setDraft(normalized);
      if (normalized !== value) onChange(normalized);
    } else {
      setDraft(value);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        commitDraft(draft);
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraft(value);
        setOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, draft, value]);

  const [curHour, curMin] = (parseFlexibleTime(value) || '09:00').split(':');

  const pickHour = (h: string) => {
    const next = `${h}:${curMin}`;
    setDraft(next);
    onChange(next);
  };

  const pickMinute = (m: string) => {
    const next = `${curHour}:${m}`;
    setDraft(next);
    onChange(next);
    setOpen(false);
    inputRef.current?.blur();
  };

  const pillStyle = isDark
    ? open
      ? 'bg-[#3b2e26] border-[#f09e5b] text-[#fff6ea] ring-2 ring-[#e68846]/25 selection:bg-[#e68846]/45 selection:text-[#fff6ea]'
      : 'bg-[#2c241f] border-[#4b3d35] text-[#f7efe4] hover:border-[#6e594c] selection:bg-[#e68846]/45 selection:text-[#fff6ea]'
    : open
      ? 'bg-[#fffcf7] border-[#e68443] text-[#3f3027] ring-2 ring-[#e68443]/20 selection:bg-[#f7d4b2] selection:text-[#3f3027]'
      : 'bg-[#fffcf7] border-[#e2d2be] text-[#3f3027] hover:border-[#d4bca0] selection:bg-[#f7d4b2] selection:text-[#3f3027]';

  const popoverStyle = isDark
    ? 'bg-[#2b231e] border border-[#4a3c34] text-[#f4eadf] shadow-[0_12px_28px_rgba(0,0,0,0.48)]'
    : 'bg-[#fffaf2] border border-[#e6d6c2] text-[#3f3027] shadow-[0_12px_28px_rgba(92,64,42,0.16)]';

  const itemIdle = isDark
    ? 'hover:bg-[#3e322b] text-[#d8c7b8]'
    : 'hover:bg-[#f2e7d7] text-[#5e4b3d]';

  const itemActive = isDark
    ? 'bg-[#e68846]/30 text-[#ffd2a6] ring-1 ring-[#e68846]/65 font-semibold'
    : 'bg-[#f9e1c7] text-[#a85118] ring-1 ring-[#e68443]/55 font-semibold';

  const subText = isDark ? 'text-[#a69485]' : 'text-[#96816f]';
  const divider = isDark ? 'border-[#44372f]' : 'border-[#eadcc9]';

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        maxLength={5}
        aria-label={ariaLabel}
        value={draft}
        onFocus={(e) => {
          setOpen(true);
          e.currentTarget.select();
        }}
        onBlur={() => {
          commitDraft(draft);
          setOpen(false);
        }}
        onClick={() => setOpen(true)}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitDraft(draft);
            setOpen(false);
            e.currentTarget.blur();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            const next = stepMinutes(draft, 15);
            setDraft(next);
            onChange(next);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            const next = stepMinutes(draft, -15);
            setDraft(next);
            onChange(next);
          }
        }}
        className={`w-[58px] px-2 py-1 rounded-[10px] border outline-none text-center text-[11.5px] font-medium tabular transition cursor-pointer ${pillStyle}`}
      />

      {open && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          className={`absolute top-full mt-1.5 z-50 w-[212px] rounded-[16px] p-2.5 ${popoverStyle} ${
            popoverAlign === 'center' ? 'left-1/2 -translate-x-1/2' : 'right-0'
          }`}
        >
          <div className="grid grid-cols-6 gap-1">
            {HOURS.map((h) => {
              const active = h === curHour;
              return (
                <button
                  key={h}
                  type="button"
                  onClick={() => pickHour(h)}
                  className={`h-[24px] rounded-[8px] text-[11px] tabular transition cursor-pointer ${
                    active ? itemActive : itemIdle
                  }`}
                >
                  {h}
                </button>
              );
            })}
          </div>

          <div className={`mt-2 pt-2 border-t border-dashed ${divider} flex items-center justify-between gap-1`}>
            <span className={`text-[10px] font-medium shrink-0 ${subText}`}>分钟</span>
            <div className="grid grid-cols-4 gap-1 flex-1 max-w-[152px]">
              {MINUTE_CHIPS.map((m) => {
                const active = m === curMin;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => pickMinute(m)}
                    className={`h-[24px] rounded-[8px] text-[11px] tabular transition cursor-pointer ${
                      active ? itemActive : itemIdle
                    }`}
                  >
                    :{m}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

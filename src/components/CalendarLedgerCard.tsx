import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Cat,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  HelpCircle,
  ImageDown,
  Moon,
  Pause,
  Pencil,
  Pin,
  Play,
  Plus,
  Power,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AppSettings, AppState, SalaryMode } from '../types';
import { CAT_SKINS } from '../skins';
import {
  computeActiveEarned,
  computeTodayNetSlackingSec,
  formatCompactTileMoney,
  formatDuration,
  formatSignedMoney,
  formatTimeHM,
  getCatName,
  getHarvestFishCount,
  getHourlyRate,
  getMonthTotals,
  getSessionKind,
  getSessionsForDate,
  isOvernightRange,
  isOvertimeNow,
  toDateKey,
} from '../store';
import { TimePickerPill } from './TimePickerPill';
import { renderMonthShareCardDataUrl } from '../shareCard';
import { OnboardingFlow } from './OnboardingFlow';

interface CalendarLedgerCardProps {
  state: AppState;
  nowMs: number;
  onUpdateState: (updater: AppState | ((prev: AppState) => AppState)) => void;
  onToggleFishing: () => void;
  onClose?: () => void;
}

type CardTab = 'journal' | 'skins' | 'settings';

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const SCALE_PRESETS = [
  { label: '小巧', value: 0.85 },
  { label: '标准', value: 1.0 },
  { label: '舒适', value: 1.2 },
  { label: '超大', value: 1.4 },
];

/**
 * Converts a KeyboardEvent into an Electron Accelerator string (e.g. "Alt+M", "Ctrl+Shift+H").
 * Uses `e.code` so Chinese IME or CapsLock never corrupts shortcut recording.
 */
function keyEventToAccelerator(e: KeyboardEvent): string | null {
  const mods: string[] = [];
  if (e.metaKey) mods.push('Cmd');
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (mods.length === 0) return null;

  const code = e.code || '';
  if (
    code.startsWith('Control') ||
    code.startsWith('Alt') ||
    code.startsWith('Shift') ||
    code.startsWith('Meta')
  ) {
    return null;
  }

  let mainKey: string | null = null;
  if (/^Key[A-Z]$/.test(code)) mainKey = code.slice(3);
  else if (/^Digit[0-9]$/.test(code)) mainKey = code.slice(5);
  else if (/^F([1-9]|1[0-2])$/.test(code)) mainKey = code;
  else if (code === 'Space') mainKey = 'Space';
  else if (code === 'Backquote') mainKey = '`';
  else if (code === 'Minus') mainKey = '-';
  else if (code === 'Equal') mainKey = '=';
  else if (code === 'BracketLeft') mainKey = '[';
  else if (code === 'BracketRight') mainKey = ']';

  if (!mainKey) return null;
  return [...mods, mainKey].join('+');
}

export const CalendarLedgerCard: React.FC<CalendarLedgerCardProps> = ({
  state,
  nowMs,
  onUpdateState,
  onToggleFishing,
  onClose,
}) => {
  const isDark = state.settings.theme === 'dark';
  const todayDate = new Date(nowMs);
  const todayKey = toDateKey(nowMs);

  const [activeTab, setActiveTab] = useState<CardTab>('journal');
  const [showGuide, setShowGuide] = useState(false);
  const [viewYear, setViewYear] = useState(todayDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(todayDate.getMonth());
  const [selectedKey, setSelectedKey] = useState(todayKey);
  const [newTagText, setNewTagText] = useState('');
  const [recordingBossKey, setRecordingBossKey] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const shareTimerRef = useRef<number | null>(null);
  const bossBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    return () => {
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      window.moyuAPI?.setBossKeyPaused(false);
    };
  }, []);

  // Stop boss-key recording if user leaves Settings tab
  useEffect(() => {
    if (activeTab !== 'settings' && recordingBossKey) {
      setRecordingBossKey(false);
      window.moyuAPI?.setBossKeyPaused(false);
    }
  }, [activeTab, recordingBossKey]);

  // Capture custom boss-key combination while recording
  useEffect(() => {
    if (!recordingBossKey) return;
    window.moyuAPI?.setBossKeyPaused(true);

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingBossKey(false);
        window.moyuAPI?.setBossKeyPaused(false);
        return;
      }
      const acc = keyEventToAccelerator(e);
      if (acc) {
        onUpdateState((prev) => ({
          ...prev,
          settings: { ...prev.settings, bossKey: acc },
        }));
        setRecordingBossKey(false);
        window.moyuAPI?.setBossKeyPaused(false);
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (bossBtnRef.current && !bossBtnRef.current.contains(e.target as Node)) {
        setRecordingBossKey(false);
        window.moyuAPI?.setBossKeyPaused(false);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, [recordingBossKey, onUpdateState]);

  const handleExportShareCard = async () => {
    const dataUrl = renderMonthShareCardDataUrl({
      state,
      year: viewYear,
      monthZeroBased: viewMonth,
      nowMs,
    });
    const safeCat = getCatName(state.settings);
    const fileName = `${safeCat}-手账-${viewYear}-${String(viewMonth + 1).padStart(2, '0')}.png`;

    let label = '已存图';
    if (window.moyuAPI) {
      const res = await window.moyuAPI.saveShareCard(dataUrl, fileName);
      label = res.savedPath ? '已存图' : res.copied ? '已复制' : '已生成';
    } else {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = fileName;
      a.click();
    }

    setShareFeedback(label);
    if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    shareTimerRef.current = window.setTimeout(() => {
      setShareFeedback(null);
      shareTimerRef.current = null;
    }, 1900);
  };

  const { dayMap, monthEarned, activeDays } = useMemo(
    () => getMonthTotals(state, viewYear, viewMonth, nowMs),
    [state, viewYear, viewMonth, nowMs],
  );

  const todayCompleted = useMemo(
    () => getSessionsForDate(state.sessions, todayKey).reduce((acc, s) => acc + s.earned, 0),
    [state.sessions, todayKey],
  );
  const { durationSec: activeSec, earned: activeEarned, kind: activeKind } = computeActiveEarned(state, nowMs);
  const isOvertimeActive = Boolean(state.activeSession && activeKind === 'overtime');
  const todayTotal = todayCompleted + activeEarned;
  const isTodayNegative = todayTotal < -0.004 || (isOvertimeActive && todayTotal <= 0.004);
  const netSlackingSec = computeTodayNetSlackingSec(state, nowMs);
  const harvestFishCount = getHarvestFishCount(netSlackingSec);
  const isNowOvertimeHour = isOvertimeNow(nowMs, state.settings);
  const workStartTime = state.settings.workStartTime || '09:00';
  const workEndTime = state.settings.workEndTime || state.settings.offWorkTime || '18:00';
  const lunchEnabled = state.settings.lunchEnabled !== false;
  const lunchStartTime = state.settings.lunchStartTime || '12:00';
  const lunchEndTime = state.settings.lunchEndTime || '13:30';
  const isNightShift = isOvernightRange(workStartTime, workEndTime);

  const selectedSessions = useMemo(
    () => getSessionsForDate(state.sessions, selectedKey),
    [state.sessions, selectedKey],
  );
  const selectedDayInfo = dayMap.get(selectedKey) || { earned: 0, durationSec: 0 };
  const isSelectedToday = selectedKey === todayKey;
  const hourlyRate = getHourlyRate(state.settings);
  const coffeePrice = Math.max(1, state.settings.coffeePrice || 28);
  const isMonthNegative = monthEarned < -0.004;
  const coffeeCount = Math.max(0, Math.floor(monthEarned / coffeePrice));
  const lostCoffeeCount = Math.floor(Math.abs(monthEarned) / coffeePrice);
  const displayCatName = getCatName(state.settings);
  const todayHeadline = isOvertimeActive
    ? '正在倒贴'
    : isTodayNegative
      ? '今天倒贴了'
      : state.activeSession
        ? '正在偷摸'
        : '今天偷摸了';
  const currentScale = state.settings.petScale ?? 1.0;
  const lightingMode = state.settings.lightingMode ?? 'auto';

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ day: number | null; key: string | null }> = [];
    for (let i = 0; i < startOffset; i++) cells.push({ day: null, key: null });
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ day: d, key });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const jumpToday = () => {
    setViewYear(todayDate.getFullYear());
    setViewMonth(todayDate.getMonth());
    setSelectedKey(todayKey);
  };

  const updateSettings = (patch: Partial<AppSettings>) => {
    onUpdateState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  };

  const deleteSession = (id: string) => {
    onUpdateState((prev) => ({
      ...prev,
      sessions: prev.sessions.filter((s) => s.id !== id),
    }));
  };

  const addTag = () => {
    const trimmed = newTagText.trim();
    if (!trimmed || state.settings.tags.includes(trimmed)) return;
    updateSettings({
      tags: [...state.settings.tags, trimmed],
      currentTag: trimmed,
    });
    setNewTagText('');
  };

  const removeTag = (tag: string) => {
    if (state.settings.tags.length <= 1) return;
    const nextTags = state.settings.tags.filter((t) => t !== tag);
    updateSettings({
      tags: nextTags,
      currentTag: state.settings.currentTag === tag ? nextTags[0] : state.settings.currentTag,
    });
  };

  // Warm Ceramic & Stationery Theme Tokens (Zero cold AI SaaS blue-slate!)
  const panelClass = isDark ? 'panel-dark' : 'panel-light';
  const wellClass = isDark ? 'well-dark' : 'well-light';
  const subText = isDark ? 'text-[#b5a394]' : 'text-[#8c7766]';
  const divider = isDark ? 'border-[#44372f]' : 'border-[#eadcc9]';
  const chipBg = isDark
    ? 'bg-[#352b25] hover:bg-[#41352e] text-[#f3e8db]'
    : 'bg-[#f1e7d8] hover:bg-[#e8dac6] text-[#4b3a2f]';
  const activeChip = isDark
    ? 'bg-[#e68846]/25 text-[#f6b882] ring-1 ring-[#e68846]/55 font-medium'
    : 'bg-[#f9e1c7] text-[#a85118] ring-1 ring-[#e68846]/55 font-medium';
  const inputBg = isDark
    ? 'bg-[#2c241f] border-[#4b3d35] text-[#f7efe4] focus:border-[#f09e5b]'
    : 'bg-[#fffcf7] border-[#e2d2be] text-[#3f3027] focus:border-[#e68443]';
  const accentMoney = isDark ? 'text-[#f6b479]' : 'text-[#cf6a29]';
  const overtimeMoney = isDark ? 'text-[#f092a0]' : 'text-[#c24d61]';

  // Soft watercolor-ceramic calendar tiles (dusty-rose for net overtime / parchment / mint / apricot / coral)
  const getHeatClass = (earned: number) => {
    if (earned < -0.004) {
      return isDark
        ? 'bg-[#4f2d36] text-[#f4b3be]'
        : 'bg-[#f8dce1] text-[#a33b4f]';
    }
    if (earned <= 0.004) {
      return isDark
        ? 'bg-[#2e2621] text-[#8d7c6e]'
        : 'bg-[#f4ece0] text-[#a59180]';
    }
    if (earned < hourlyRate * 0.35) {
      return isDark
        ? 'bg-[#334b49] text-[#c7eeea]'
        : 'bg-[#ddf2ef] text-[#2c6d68]';
    }
    if (earned < hourlyRate * 0.85) {
      return isDark
        ? 'bg-[#5c3f2b] text-[#fde0be]'
        : 'bg-[#fae2c3] text-[#8d4a1b]';
    }
    return isDark
      ? 'bg-[#7d4733] text-[#ffece3]'
      : 'bg-[#f5c09b] text-[#6e2e11] font-medium';
  };

  const selectedLabel = (() => {
    const [, m, d] = selectedKey.split('-');
    return `${Number(m)}月${Number(d)}日${isSelectedToday ? ' · 今天' : ''}`;
  })();

  const TABS: Array<{ id: CardTab; label: string; icon: React.ReactNode }> = [
    { id: 'journal', label: '手账', icon: <BookOpen className="w-3 h-3 shrink-0" /> },
    { id: 'skins', label: '猫猫', icon: <Cat className="w-3 h-3 shrink-0" /> },
    { id: 'settings', label: '设置', icon: <SlidersHorizontal className="w-3 h-3 shrink-0" /> },
  ];

  const showOnboarding = state.settings.onboardingCompleted === false;

  return (
    <div className={`${panelClass} w-[344px] h-[536px] rounded-[26px] p-3.5 flex flex-col select-none`}>
      {showOnboarding ? (
        <OnboardingFlow
          state={state}
          isDark={isDark}
          wellClass={wellClass}
          subText={subText}
          chipBg={chipBg}
          activeChip={activeChip}
          inputBg={inputBg}
          onUpdateSettings={updateSettings}
          onFinish={() => {
            setShowGuide(false);
            setActiveTab('journal');
            updateSettings({ onboardingCompleted: true });
          }}
          onClose={onClose}
        />
      ) : (
        <>
      {/* Cozy Stationery Top Bar: Editable Cat Name + Warm Segmented Tabs */}
      <div className="flex items-center justify-between gap-1.5 pb-2.5 shrink-0">
        <div className="flex items-center gap-1.5 pl-0.5 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              isOvertimeActive
                ? 'bg-[#d65d72] shadow-[0_0_8px_rgba(214,93,114,0.8)] animate-pulse'
                : state.activeSession
                  ? 'bg-[#ea8442] shadow-[0_0_8px_rgba(234,132,66,0.75)] animate-pulse'
                  : isDark
                    ? 'bg-[#6ec2bd]/70'
                    : 'bg-[#6ec2bd]'
            }`}
          />
          {editingName ? (
            <input
              type="text"
              autoFocus
              maxLength={10}
              value={nameDraft}
              placeholder="摸鱼猫"
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={() => {
                updateSettings({ catName: nameDraft.trim().slice(0, 10) || '摸鱼猫' });
                setEditingName(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  updateSettings({ catName: nameDraft.trim().slice(0, 10) || '摸鱼猫' });
                  setEditingName(false);
                } else if (e.key === 'Escape') {
                  setEditingName(false);
                }
              }}
              className={`w-[74px] px-1.5 py-0.5 rounded-[8px] border text-[12px] font-semibold outline-none ${inputBg}`}
            />
          ) : (
            <button
              type="button"
              aria-label="修改小猫名字"
              onClick={() => {
                setNameDraft(displayCatName);
                setEditingName(true);
              }}
              className="group flex items-center gap-1 min-w-0 cursor-pointer rounded-md px-0.5 -mx-0.5 transition hover:opacity-85"
            >
              <span className="text-[13px] font-semibold tracking-tight truncate max-w-[66px]">
                {displayCatName}
              </span>
              <Pencil className={`w-2.5 h-2.5 shrink-0 opacity-35 group-hover:opacity-85 transition ${subText}`} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <div className={`flex items-center p-0.5 rounded-full ${wellClass}`}>
            {TABS.map((t) => {
              const active = !showGuide && activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setShowGuide(false);
                    setActiveTab(t.id);
                  }}
                  className={`px-2 py-1 rounded-full text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer ${
                    active
                      ? isDark
                        ? 'bg-[#46382f] text-[#fff6ea] shadow-xs font-medium'
                        : 'bg-[#fffcf7] text-[#3f3027] shadow-xs font-medium'
                      : `${subText} hover:opacity-90`
                  }`}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            aria-label="互动指南"
            onClick={() => setShowGuide((v) => !v)}
            className={`p-1.5 rounded-full transition cursor-pointer ${showGuide ? activeChip : chipBg}`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </button>

          {onClose && (
            <button
              type="button"
              aria-label="收起"
              onClick={onClose}
              className={`p-1.5 rounded-full transition cursor-pointer ${chipBg}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* QUIET IN-CARD INTERACTION GUIDE (only visible when clicking ?) */}
      {showGuide && (
        <div className="flex-1 overflow-y-auto thin-scroll space-y-2 pr-0.5 text-xs min-h-0 pt-1">
          <div className="flex items-center justify-between px-0.5">
            <span className="font-semibold">互动与看板指南</span>
            <button
              type="button"
              onClick={() => {
                setShowGuide(false);
                updateSettings({ onboardingCompleted: false });
              }}
              className={`text-[11px] px-2.5 py-0.5 rounded-full transition cursor-pointer ${activeChip}`}
            >
              重看新手引导
            </button>
          </div>
          {[
            ['打开看板', '点底部金额牌 / 右键小猫'],
            ['隐藏金额', '悬停小猫点眼睛标 / 设置切换'],
            ['单击小猫', '开始或暂停计时'],
            ['单击鱼缸', '逗小鱼'],
            ['头顶来回揉', '摸头踩奶'],
            ['按住拖动', '移动位置'],
            ['调整大小', '拖右下角 / Ctrl + 滚轮'],
            ['自动停表', '跨午休或下班自动结算'],
            ['老板键', `${state.settings.bossKey} 一键隐藏`],
          ].map(([key, desc]) => (
            <div key={key} className={`flex items-center justify-between gap-2 px-3 py-2 rounded-[13px] ${wellClass}`}>
              <span className="font-medium shrink-0">{key}</span>
              <span className={`text-[11px] text-right ${subText}`}>{desc}</span>
            </div>
          ))}
        </div>
      )}

      {/* TAB 1: COZY HAND-JOURNAL (Unified smooth scroll + sticky selected-day header!) */}
      {!showGuide && activeTab === 'journal' && (
        <div className="flex-1 overflow-y-auto thin-scroll pr-0.5 min-h-0">
          {/* Warm Linen Harvest Summary Ticket */}
          <div className={`${wellClass} rounded-[18px] px-3.5 py-2 flex items-center justify-between gap-2`}>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className={`text-[11px] whitespace-nowrap ${
                    isTodayNegative
                      ? overtimeMoney
                      : state.activeSession
                        ? accentMoney
                        : subText
                  }`}
                >
                  {todayHeadline}
                </span>
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full tabular whitespace-nowrap ${
                    isDark ? 'bg-[#334b49] text-[#c7eeea]' : 'bg-[#ddf2ef] text-[#2c6d68]'
                  }`}
                >
                  🐟 ×{harvestFishCount}
                </span>
              </div>
              <div
                className={`flex items-baseline gap-0.5 mt-0.5 whitespace-nowrap ${
                  isTodayNegative ? overtimeMoney : ''
                }`}
              >
                <span className={`text-xs font-medium ${isTodayNegative ? overtimeMoney : subText}`}>
                  {isTodayNegative ? '-¥' : '¥'}
                </span>
                <span className="text-[23px] font-semibold tracking-tight tabular leading-none">
                  {Math.abs(todayTotal).toFixed(2)}
                </span>
              </div>
            </div>

            <div className={`pl-3 border-l border-dashed ${divider} text-right shrink-0`}>
              <div className={`text-[11px] whitespace-nowrap ${isMonthNegative ? overtimeMoney : subText}`}>
                {viewMonth + 1}月{isMonthNegative ? '共倒贴' : '共偷摸'}
              </div>
              <div
                className={`text-sm font-semibold tabular mt-0.5 whitespace-nowrap ${
                  isMonthNegative ? overtimeMoney : accentMoney
                }`}
              >
                {formatSignedMoney(monthEarned)}
              </div>
              <div className={`text-[10.5px] whitespace-nowrap ${subText}`}>
                {isMonthNegative
                  ? lostCoffeeCount > 0
                    ? `${activeDays}天 · 亏掉${lostCoffeeCount}杯咖啡`
                    : `${activeDays}天 · 含泪倒贴`
                  : coffeeCount > 0
                    ? `${activeDays}天 · 白喝${coffeeCount}杯咖啡`
                    : activeDays > 0
                      ? `${activeDays}天 · 刚开张偷摸`
                      : '还没开张偷摸'}
              </div>
            </div>
          </div>

          {/* Month Navigation */}
          <div className="flex items-center justify-between mt-2.5 mb-1 px-0.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className={`p-1 rounded-full transition cursor-pointer ${chipBg}`}
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-semibold tabular px-1.5">
                {viewYear} 年 {viewMonth + 1} 月
              </span>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className={`p-1 rounded-full transition cursor-pointer ${chipBg}`}
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <span className={`text-[11px] tabular whitespace-nowrap ${subText}`}>
                身价 ¥{hourlyRate.toFixed(0)}/h
              </span>
              {selectedKey !== todayKey && (
                <button
                  type="button"
                  onClick={jumpToday}
                  className={`text-[10.5px] px-2 py-0.5 rounded-full transition cursor-pointer ${chipBg}`}
                >
                  回今天
                </button>
              )}
              <button
                type="button"
                aria-label="生成手账分享图"
                onClick={handleExportShareCard}
                className={`px-1.5 py-0.5 rounded-full text-[10.5px] flex items-center gap-1 transition cursor-pointer ${
                  shareFeedback ? activeChip : chipBg
                }`}
              >
                {shareFeedback ? (
                  <>
                    <Check className="w-3 h-3" />
                    <span>{shareFeedback}</span>
                  </>
                ) : (
                  <ImageDown className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Weekday Labels */}
          <div className={`grid grid-cols-7 gap-1 text-center text-[10.5px] ${subText} mb-1 px-0.5`}>
            {WEEKDAYS.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>

          {/* Soft Pebble Calendar Grid */}
          <div className="grid grid-cols-7 gap-1 px-0.5">
            {calendarCells.map((cell, idx) => {
              if (!cell.day || !cell.key) {
                return <div key={`empty-${idx}`} className="h-[31px]" />;
              }
              const info = dayMap.get(cell.key);
              const earned = info?.earned || 0;
              const isSelected = cell.key === selectedKey;
              const isToday = cell.key === todayKey;

              const tileLabel = formatCompactTileMoney(earned);

              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setSelectedKey(cell.key!)}
                  className={`h-[31px] rounded-[10px] px-0.5 flex flex-col items-center justify-center leading-none overflow-hidden transition cursor-pointer hover:scale-[1.04] ${getHeatClass(
                    earned,
                  )} ${
                    isSelected
                      ? 'ring-2 ring-[#e68443] shadow-xs'
                      : isToday
                        ? isDark
                          ? 'ring-1 ring-[#b5a394]/60'
                          : 'ring-1 ring-[#8c7766]/55'
                        : ''
                  }`}
                >
                  <span className="text-[11px] font-medium leading-none">{cell.day}</span>
                  {tileLabel && (
                    <span
                      className={`${
                        tileLabel.length >= 5 ? 'text-[8px] tracking-tighter' : 'text-[9px]'
                      } opacity-90 tabular whitespace-nowrap leading-none mt-0.5`}
                    >
                      {tileLabel}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Hairline divider above sticky day header */}
          <div className={`border-t border-dashed ${divider} mt-2.5`} />

          {/* Sticky Selected Day Header (stays pinned cleanly when scrolling long daily logs!) */}
          <div
            className={`sticky top-0 z-10 flex items-center justify-between py-2 px-0.5 text-xs backdrop-blur-xs ${
              isDark ? 'bg-[#261e1a]/95' : 'bg-[#fbf4e9]/95'
            }`}
          >
            <span className="font-semibold whitespace-nowrap">{selectedLabel}</span>
            <span
              className={`tabular text-[11px] whitespace-nowrap ${
                selectedDayInfo.earned < -0.004 ? overtimeMoney : subText
              }`}
            >
              {selectedDayInfo.durationSec > 0
                ? `${formatDuration(selectedDayInfo.durationSec)} · ${formatSignedMoney(selectedDayInfo.earned)}`
                : selectedKey > todayKey
                  ? '这天还没来'
                  : isSelectedToday
                    ? '今天还没开摸'
                    : '这天好老实'}
            </span>
          </div>

          {/* Selected Day Session Notes (flows naturally with full card viewport on scroll!) */}
          <div className="space-y-1.5 text-xs pb-1">
            {isSelectedToday && state.activeSession && (
              <div
                className={`flex items-center justify-between px-2.5 py-2 rounded-[14px] ${
                  isOvertimeActive
                    ? isDark
                      ? 'bg-[#4b2d35] border border-[#d65d72]/45'
                      : 'bg-[#fbe4e8] border border-[#ebaeb8]'
                    : isDark
                      ? 'bg-[#4f3625] border border-[#e68846]/40'
                      : 'bg-[#fdecd8] border border-[#f0c093]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full animate-pulse shrink-0 ${
                      isOvertimeActive ? 'bg-[#d65d72]' : 'bg-[#e68443]'
                    }`}
                  />
                  <span className="font-medium truncate">{state.activeSession.tag}</span>
                  <span className={`tabular text-[11px] ${subText} shrink-0`}>{formatDuration(activeSec)}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={`font-semibold tabular whitespace-nowrap ${isOvertimeActive ? overtimeMoney : accentMoney}`}>
                    {isOvertimeActive
                      ? `-¥${Math.abs(activeEarned).toFixed(2)}`
                      : formatSignedMoney(activeEarned, true)}
                  </span>
                  <button
                    type="button"
                    aria-label={isOvertimeActive ? '停止加班' : '暂停摸鱼'}
                    onClick={onToggleFishing}
                    className={`p-1 rounded-full transition cursor-pointer ${chipBg}`}
                  >
                    <Pause className="w-3 h-3" />
                  </button>
                </div>
              </div>
            )}

            {selectedSessions.map((s) => {
              const isOt = getSessionKind(s) === 'overtime';
              return (
                <div
                  key={s.id}
                  className={`group flex items-center justify-between px-2.5 py-1.5 rounded-[13px] ${wellClass}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`tabular text-[11px] ${subText} shrink-0`}>{formatTimeHM(s.start)}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10.5px] truncate ${
                        isOt
                          ? isDark
                            ? 'bg-[#54303a] text-[#f4b3be]'
                            : 'bg-[#fae2e6] text-[#a33b4f]'
                          : isDark
                            ? 'bg-[#3e332c] text-[#ebd8c3]'
                            : 'bg-[#fffaf2] text-[#6d5441]'
                      }`}
                    >
                      {s.tag}
                    </span>
                    <span className={`tabular text-[11px] ${subText} shrink-0`}>{formatDuration(s.durationSec)}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className={`font-semibold tabular ${isOt ? overtimeMoney : ''}`}>
                      {formatSignedMoney(s.earned, true)}
                    </span>
                    <button
                      type="button"
                      aria-label="删除"
                      onClick={() => deleteSession(s.id)}
                      className={`opacity-0 group-hover:opacity-100 p-1 rounded-full transition cursor-pointer hover:text-rose-500 ${subText}`}
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}

            {selectedSessions.length === 0 && !(isSelectedToday && state.activeSession) && (
              <div className={`flex flex-col items-center justify-center gap-2 py-6 ${subText}`}>
                <span className="text-[11.5px]">
                  {selectedKey > todayKey
                    ? '日子还没到呢'
                    : isSelectedToday
                      ? isNowOvertimeHour
                        ? '下班时间到，开启要倒贴哦'
                        : '今天还没偷摸过，先歇会儿？'
                      : '这天居然一秒都没偷摸'}
                </span>
                {isSelectedToday && (
                  <button
                    type="button"
                    onClick={onToggleFishing}
                    className={`px-3.5 py-1.5 rounded-full text-xs flex items-center gap-1.5 transition cursor-pointer ${activeChip}`}
                  >
                    <Play className="w-3 h-3" />
                    <span>{isNowOvertimeHour ? '含泪加班' : '开始偷摸'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: COLLECTIBLE CAT STUDIO (Name + 6 Skins + Pet Size + Lighting) */}
      {!showGuide && activeTab === 'skins' && (
        <div className="flex-1 overflow-y-auto thin-scroll space-y-3.5 pr-0.5 text-xs min-h-0">
          {/* Custom Cat Name */}
          <div className={`${wellClass} rounded-[16px] px-3 py-2 flex items-center justify-between gap-2`}>
            <span className="font-semibold shrink-0">名字</span>
            <input
              type="text"
              maxLength={10}
              value={state.settings.catName ?? '摸鱼猫'}
              placeholder="给小猫起个名字"
              onChange={(e) => updateSettings({ catName: e.target.value.slice(0, 10) })}
              onBlur={(e) => {
                const cleaned = e.target.value.trim().slice(0, 10);
                if (!cleaned) updateSettings({ catName: '摸鱼猫' });
                else if (cleaned !== state.settings.catName) updateSettings({ catName: cleaned });
              }}
              className={`w-36 px-2.5 py-1 rounded-[10px] border text-right text-[12px] font-medium outline-none ${inputBg}`}
            />
          </div>

          {/* Skin Collection Grid */}
          <div className="space-y-2">
            <div className="font-semibold px-0.5">毛色</div>

            <div className="grid grid-cols-2 gap-2">
              {CAT_SKINS.map((s) => {
                const active = (state.settings.skin || 'apricot') === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => updateSettings({ skin: s.id })}
                    className={`p-2.5 rounded-[16px] flex items-center gap-2.5 text-left transition cursor-pointer ${
                      active
                        ? isDark
                          ? 'bg-[#463428] ring-2 ring-[#e68846]'
                          : 'bg-[#fff9f0] ring-2 ring-[#e68443] shadow-xs'
                        : `${wellClass} hover:scale-[1.01]`
                    }`}
                  >
                    <div className="relative w-9 h-9 shrink-0 flex items-center justify-center">
                      <span
                        className="w-8 h-8 rounded-full border-2 border-white/80 shadow-xs block"
                        style={{
                          background: `radial-gradient(circle at 30% 30%, ${s.swatch} 54%, ${s.accentSwatch} 55%)`,
                        }}
                      />
                      {active && (
                        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#e68443] text-white flex items-center justify-center shadow-xs">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-[12.5px] leading-tight">{s.name}</div>
                      <div className={`text-[10.5px] mt-0.5 truncate ${subText}`}>{s.subtitle}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pet Size Presets */}
          <div className={`pt-3 border-t border-dashed ${divider} space-y-2`}>
            <div className="flex items-center justify-between px-0.5">
              <span className="font-semibold">大小</span>
              <span className={`tabular text-[11px] font-medium ${accentMoney}`}>
                {Math.round(currentScale * 100)}%
              </span>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {SCALE_PRESETS.map((p) => {
                const isActive = Math.abs(currentScale - p.value) < 0.04;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => updateSettings({ petScale: p.value })}
                    className={`py-1.5 rounded-[12px] text-[11.5px] transition cursor-pointer ${
                      isActive ? activeChip : chipBg
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Lighting Switch */}
          <div className={`pt-3 border-t border-dashed ${divider} space-y-2`}>
            <div className="font-semibold px-0.5">灯光</div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => updateSettings({ lightingMode: 'auto' })}
                className={`py-2 px-2.5 rounded-[13px] flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  lightingMode === 'auto' ? activeChip : chipBg
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>随时间</span>
              </button>
              <button
                type="button"
                onClick={() => updateSettings({ lightingMode: 'sunlit' })}
                className={`py-2 px-2.5 rounded-[13px] flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  lightingMode === 'sunlit' ? activeChip : chipBg
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>暖阳</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: MINIMAL PREFERENCES (Salary, Tags, Appearance, Sound, Boss Key) */}
      {!showGuide && activeTab === 'settings' && (
        <div className="flex-1 overflow-y-auto thin-scroll space-y-3.5 pr-0.5 text-xs min-h-0">
          {/* Salary Conversion */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-0.5">
              <span className="font-semibold">薪资换算</span>
              <span className={`tabular font-medium ${accentMoney}`}>≈ ¥{hourlyRate.toFixed(2)} / 小时</span>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['monthly', '月薪'],
                  ['daily', '日薪'],
                  ['hourly', '时薪'],
                ] as Array<[SalaryMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => updateSettings({ salaryMode: mode })}
                  className={`py-1.5 rounded-[12px] transition cursor-pointer ${
                    state.settings.salaryMode === mode ? activeChip : chipBg
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="flex flex-col gap-1">
                <span className={`text-[10.5px] ${subText}`}>金额 (¥)</span>
                <input
                  type="number"
                  min={0}
                  value={state.settings.salaryAmount}
                  onChange={(e) => updateSettings({ salaryAmount: Math.max(0, Number(e.target.value) || 0) })}
                  className={`px-2.5 py-1.5 rounded-[12px] border outline-none tabular ${inputBg}`}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className={`text-[10.5px] ${subText}`}>月计薪天</span>
                <input
                  type="number"
                  step="0.25"
                  min={1}
                  max={31}
                  value={state.settings.workDaysPerMonth}
                  onChange={(e) =>
                    updateSettings({ workDaysPerMonth: Math.max(1, Number(e.target.value) || 21.75) })
                  }
                  className={`px-2.5 py-1.5 rounded-[12px] border outline-none tabular ${inputBg}`}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className={`text-[10.5px] ${subText}`}>日工时(h)</span>
                <input
                  type="number"
                  step="0.5"
                  min={1}
                  max={24}
                  value={state.settings.workHoursPerDay}
                  onChange={(e) =>
                    updateSettings({ workHoursPerDay: Math.max(1, Number(e.target.value) || 8) })
                  }
                  className={`px-2.5 py-1.5 rounded-[12px] border outline-none tabular ${inputBg}`}
                />
              </label>
            </div>

            {/* Minimal Work & Optional Break Schedule (supports day & overnight shifts cleanly!) */}
            <div className="space-y-1.5 pt-0.5">
              <div className={`flex items-center justify-between px-2.5 py-1.5 rounded-[12px] ${wellClass}`}>
                <span className={`text-[11px] font-medium shrink-0 ${subText}`}>上班</span>
                <div className="flex items-center gap-1.5">
                  <TimePickerPill
                    ariaLabel="上班开始时间"
                    value={workStartTime}
                    onChange={(v) => updateSettings({ workStartTime: v })}
                    isDark={isDark}
                  />
                  <span className={`text-[11px] ${subText}`}>~</span>
                  <TimePickerPill
                    ariaLabel="下班结束时间"
                    value={workEndTime}
                    onChange={(v) => updateSettings({ workEndTime: v, offWorkTime: v })}
                    isDark={isDark}
                  />
                  {isNightShift && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full shrink-0 ${
                        isDark ? 'bg-[#3c354c] text-[#cbc2eb]' : 'bg-[#ece8f8] text-[#5e528c]'
                      }`}
                    >
                      次日
                    </span>
                  )}
                </div>
              </div>

              <div className={`flex items-center justify-between px-2.5 py-1.5 rounded-[12px] ${wellClass}`}>
                <span className={`text-[11px] font-medium shrink-0 ${subText}`}>午休</span>
                {lunchEnabled ? (
                  <div className="flex items-center gap-1.5">
                    <TimePickerPill
                      ariaLabel="午休开始时间"
                      value={lunchStartTime}
                      onChange={(v) => updateSettings({ lunchStartTime: v })}
                      isDark={isDark}
                    />
                    <span className={`text-[11px] ${subText}`}>~</span>
                    <TimePickerPill
                      ariaLabel="午休结束时间"
                      value={lunchEndTime}
                      onChange={(v) => updateSettings({ lunchEndTime: v })}
                      isDark={isDark}
                    />
                    <button
                      type="button"
                      onClick={() => updateSettings({ lunchEnabled: false })}
                      className={`text-[10.5px] px-1.5 py-0.5 rounded-full cursor-pointer transition shrink-0 ${chipBg}`}
                    >
                      无
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <span className={`text-[11px] ${subText}`}>不设午休</span>
                    <button
                      type="button"
                      onClick={() => updateSettings({ lunchEnabled: true })}
                      className={`text-[10.5px] px-2 py-0.5 rounded-full cursor-pointer transition shrink-0 ${activeChip}`}
                    >
                      添加
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Slacking Tags */}
          <div className={`pt-3 border-t border-dashed ${divider} space-y-2`}>
            <div className="font-semibold px-0.5">摸鱼姿势标签</div>
            <div className="flex flex-wrap gap-1.5">
              {state.settings.tags.map((tag) => (
                <span
                  key={tag}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full ${
                    state.settings.currentTag === tag ? activeChip : chipBg
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => updateSettings({ currentTag: tag })}
                    className="cursor-pointer"
                  >
                    {tag}
                  </button>
                  {state.settings.tags.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeTag(tag)}
                      className="opacity-60 hover:opacity-100 cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </span>
              ))}
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                placeholder="新增标签"
                maxLength={10}
                value={newTagText}
                onChange={(e) => setNewTagText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addTag()}
                className={`flex-1 px-2.5 py-1.5 rounded-[12px] border outline-none ${inputBg}`}
              />
              <button
                type="button"
                aria-label="添加标签"
                onClick={addTag}
                className={`px-2.5 rounded-[12px] transition cursor-pointer flex items-center gap-1 ${chipBg}`}
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Desktop & Theme Preferences */}
          <div className={`pt-3 border-t border-dashed ${divider} space-y-2`}>
            <div className="font-semibold px-0.5">外观与桌面</div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => updateSettings({ theme: isDark ? 'light' : 'dark' })}
                className={`py-2 px-2.5 rounded-[13px] flex items-center justify-center gap-1.5 transition cursor-pointer ${chipBg}`}
              >
                {isDark ? <Moon className="w-3.5 h-3.5 text-[#f3b679]" /> : <Sun className="w-3.5 h-3.5 text-[#e68443]" />}
                <span>{isDark ? '可可夜读' : '奶油手账'}</span>
              </button>

              <button
                type="button"
                onClick={() => updateSettings({ alwaysOnTop: !state.settings.alwaysOnTop })}
                className={`py-2 px-2.5 rounded-[13px] flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  state.settings.alwaysOnTop ? activeChip : chipBg
                }`}
              >
                <Pin className="w-3.5 h-3.5" />
                <span>{state.settings.alwaysOnTop ? '始终置顶' : '未置顶'}</span>
              </button>

              <button
                type="button"
                onClick={() => updateSettings({ showMoneyAlways: !(state.settings.showMoneyAlways ?? true) })}
                className={`py-2 px-2.5 rounded-[13px] flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  !(state.settings.showMoneyAlways ?? true) ? activeChip : chipBg
                }`}
              >
                {(state.settings.showMoneyAlways ?? true) ? (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    <span>金额常显</span>
                  </>
                ) : (
                  <>
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>悬停显金额</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => updateSettings({ soundEnabled: !(state.settings.soundEnabled ?? false) })}
                className={`py-2 px-2.5 rounded-[13px] flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  state.settings.soundEnabled ? activeChip : chipBg
                }`}
              >
                {state.settings.soundEnabled ? (
                  <>
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>轻音效</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="w-3.5 h-3.5" />
                    <span>静音</span>
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={() => updateSettings({ autoLaunch: !(state.settings.autoLaunch ?? false) })}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-[13px] transition cursor-pointer ${
                state.settings.autoLaunch ? activeChip : wellClass
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Power className="w-3.5 h-3.5" />
                <span>开机自启</span>
              </span>
              <span className={`text-[11px] font-medium ${state.settings.autoLaunch ? '' : subText}`}>
                {state.settings.autoLaunch ? '已开启' : '已关闭'}
              </span>
            </button>

            <div className={`flex items-center justify-between px-3 py-1.5 rounded-[13px] ${wellClass}`}>
              <span className={subText}>老板键</span>
              <div className="flex items-center gap-1.5">
                {state.settings.bossKey !== 'Alt+M' && !recordingBossKey && (
                  <button
                    type="button"
                    onClick={() => updateSettings({ bossKey: 'Alt+M' })}
                    className={`text-[10.5px] px-1.5 py-0.5 rounded-full transition cursor-pointer ${chipBg}`}
                  >
                    默认
                  </button>
                )}
                <button
                  ref={bossBtnRef}
                  type="button"
                  aria-label="自定义老板键"
                  onClick={() => setRecordingBossKey((v) => !v)}
                  className={`px-2.5 py-1 rounded-[9px] text-[11.5px] font-mono font-semibold transition cursor-pointer ${
                    recordingBossKey ? activeChip : chipBg
                  }`}
                >
                  {recordingBossKey ? '请按组合键…' : state.settings.bossKey}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
        </>
      )}
    </div>
  );
};

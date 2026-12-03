import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Keyboard,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import type { AppSettings, AppState, SalaryMode } from '../types';
import { getCatName, getHourlyRate, isOvernightRange } from '../store';
import { CAT_SKINS } from '../skins';
import { TimePickerPill } from './TimePickerPill';

interface OnboardingFlowProps {
  state: AppState;
  isDark: boolean;
  wellClass: string;
  subText: string;
  chipBg: string;
  activeChip: string;
  inputBg: string;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onFinish: () => void;
  onClose?: () => void;
}

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  state,
  isDark,
  wellClass,
  subText,
  chipBg,
  activeChip,
  inputBg,
  onUpdateSettings,
  onFinish,
  onClose,
}) => {
  const [step, setStep] = useState<0 | 1 | 2>(0);
  const [showRule, setShowRule] = useState(false);
  const hourlyRate = getHourlyRate(state.settings);
  const showMoneyAlways = state.settings.showMoneyAlways ?? true;
  const workStartTime = state.settings.workStartTime || '09:00';
  const workEndTime = state.settings.workEndTime || state.settings.offWorkTime || '18:00';
  const lunchEnabled = state.settings.lunchEnabled !== false;
  const lunchStartTime = state.settings.lunchStartTime || '12:00';
  const lunchEndTime = state.settings.lunchEndTime || '13:30';
  const isNightShift = isOvernightRange(workStartTime, workEndTime);
  const hasTriedClickingCat = Boolean(state.activeSession);
  const catName = getCatName(state.settings);

  const primaryBtn = isDark
    ? 'bg-[#ea8442] text-[#fffaf2] hover:bg-[#f09050] shadow-[0_6px_16px_rgba(234,132,66,0.28)]'
    : 'bg-[#e37d3b] text-[#fffdf8] hover:bg-[#ea8848] shadow-[0_6px_16px_rgba(227,125,59,0.26)]';

  const handleSkipOrClose = () => {
    onFinish();
    if (onClose) onClose();
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Top Progress Dots + Skip */}
      <div className="flex items-center justify-between gap-2 pb-2.5 shrink-0">
        <div className="flex items-center gap-1.5 pl-0.5">
          {[0, 1, 2].map((idx) => (
            <button
              key={idx}
              type="button"
              aria-label={`第 ${idx + 1} 步`}
              onClick={() => setStep(idx as 0 | 1 | 2)}
              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                step === idx
                  ? 'w-5 bg-[#e37d3b]'
                  : idx < step
                    ? 'w-2 bg-[#e37d3b]/55'
                    : isDark
                      ? 'w-2 bg-[#5a4a3f]'
                      : 'w-2 bg-[#dfd2c0]'
              }`}
            />
          ))}
          <span className={`text-[11px] ml-1 tabular ${subText}`}>{step + 1} / 3</span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onFinish}
            className={`text-[11px] px-2.5 py-1 rounded-full transition cursor-pointer ${chipBg}`}
          >
            跳过
          </button>
          {onClose && (
            <button
              type="button"
              aria-label="关闭引导"
              onClick={handleSkipOrClose}
              className={`p-1.5 rounded-full transition cursor-pointer ${chipBg}`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Middle Step Body */}
      <div className="flex-1 overflow-y-auto thin-scroll pr-0.5 min-h-0">
        {/* STEP 1: Coat + Salary & Hours + Local Privacy Guarantee */}
        {step === 0 && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 px-0.5">
              <Sparkles className="w-4 h-4 text-[#e37d3b] shrink-0" />
              <h2 className="text-[15px] font-bold tracking-tight">欢迎使用摸鱼小猫</h2>
            </div>

            {/* Live 3D Coat Picker + Name */}
            <div className={`${wellClass} rounded-[18px] p-2.5 space-y-2`}>
              <label className="flex items-center justify-between gap-2 px-0.5 text-[11.5px]">
                <span className="font-medium shrink-0">给小猫起个名字</span>
                <input
                  type="text"
                  maxLength={10}
                  value={state.settings.catName ?? '摸鱼猫'}
                  placeholder="摸鱼猫"
                  onChange={(e) => onUpdateSettings({ catName: e.target.value.slice(0, 10) })}
                  onBlur={(e) => {
                    const cleaned = e.target.value.trim().slice(0, 10);
                    if (!cleaned) onUpdateSettings({ catName: '摸鱼猫' });
                    else if (cleaned !== state.settings.catName) onUpdateSettings({ catName: cleaned });
                  }}
                  className={`w-32 px-2.5 py-1 rounded-[10px] border text-right text-[12px] font-medium outline-none ${inputBg}`}
                />
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {CAT_SKINS.map((sk) => {
                  const selected = state.settings.skin === sk.id;
                  return (
                    <button
                      key={sk.id}
                      type="button"
                      onClick={() => onUpdateSettings({ skin: sk.id })}
                      className={`px-2 py-1.5 rounded-[13px] flex items-center gap-1.5 transition cursor-pointer ${
                        selected
                          ? isDark
                            ? 'bg-[#46362c] ring-1.5 ring-[#ea8442]'
                            : 'bg-[#fffcf7] ring-1.5 ring-[#e37d3b] shadow-xs'
                          : chipBg
                      }`}
                    >
                      <span
                        className="w-5 h-5 rounded-full shrink-0 border border-black/10 relative overflow-hidden"
                        style={{
                          background: `radial-gradient(circle at 30% 30%, ${sk.swatch} 52%, ${sk.accentSwatch} 55%)`,
                        }}
                      >
                        {selected && (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/15">
                            <Check className="w-3 h-3 text-white stroke-[3]" />
                          </span>
                        )}
                      </span>
                      <span className="text-[11.5px] font-medium truncate">{sk.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Compact Salary & Hours Setup */}
            <div className={`${wellClass} rounded-[18px] p-3 space-y-2`}>
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-medium">薪资换算</span>
                <span className="text-[11px] font-semibold text-[#e37d3b] tabular">
                  ≈ ¥{hourlyRate.toFixed(0)} / 小时
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['monthly', '月薪'],
                    ['daily', '日薪'],
                    ['hourly', '时薪'],
                  ] as Array<[SalaryMode, string]>
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onUpdateSettings({ salaryMode: m })}
                    className={`py-1 rounded-[10px] text-[11.5px] transition cursor-pointer ${
                      state.settings.salaryMode === m ? activeChip : chipBg
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <label className="flex items-center justify-between gap-2 text-[11.5px]">
                <span className={subText}>
                  {state.settings.salaryMode === 'monthly'
                    ? '月薪金额'
                    : state.settings.salaryMode === 'daily'
                      ? '日薪金额'
                      : '时薪金额'}
                </span>
                <div className="flex items-center gap-1.5">
                  <span className={`text-[11.5px] ${subText}`}>¥</span>
                  <input
                    type="number"
                    min={0}
                    step={state.settings.salaryMode === 'monthly' ? 500 : 10}
                    value={state.settings.salaryAmount}
                    onChange={(e) => onUpdateSettings({ salaryAmount: Math.max(0, Number(e.target.value) || 0) })}
                    className={`w-28 px-2.5 py-1 rounded-[10px] text-right tabular text-[12.5px] font-semibold outline-none ${inputBg}`}
                  />
                </div>
              </label>

              {state.settings.salaryMode !== 'hourly' && (
                <div
                  className={`grid gap-2 pt-1.5 border-t text-[11px] ${
                    state.settings.salaryMode === 'monthly' ? 'grid-cols-2' : 'grid-cols-1'
                  } ${isDark ? 'border-white/8' : 'border-black/6'}`}
                >
                  {state.settings.salaryMode === 'monthly' && (
                    <label className="flex items-center justify-between gap-1.5">
                      <span className={subText}>月计薪天</span>
                      <input
                        type="number"
                        min={1}
                        max={31}
                        step={0.25}
                        value={state.settings.workDaysPerMonth}
                        onChange={(e) =>
                          onUpdateSettings({
                            workDaysPerMonth: Math.max(1, Math.min(31, Number(e.target.value) || 21.75)),
                          })
                        }
                        className={`w-16 px-2 py-1 rounded-[9px] text-right tabular text-[11.5px] outline-none ${inputBg}`}
                      />
                    </label>
                  )}
                  <label className="flex items-center justify-between gap-1.5">
                    <span className={subText}>日工时</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={1}
                        max={24}
                        step={0.5}
                        value={state.settings.workHoursPerDay}
                        onChange={(e) =>
                          onUpdateSettings({
                            workHoursPerDay: Math.max(1, Math.min(24, Number(e.target.value) || 8)),
                          })
                        }
                        className={`w-14 px-2 py-1 rounded-[9px] text-right tabular text-[11.5px] outline-none ${inputBg}`}
                      />
                      <span className={`text-[10.5px] ${subText}`}>h</span>
                    </div>
                  </label>
                </div>
              )}
            </div>

            {/* Data Privacy Reassurance */}
            <div
              className={`flex items-center gap-2 px-3 py-2 rounded-[13px] text-[11px] ${
                isDark
                  ? 'bg-[#2a3b37] text-[#bfe7de]'
                  : 'bg-[#e6f5f1] text-[#28635a]'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>数据仅存本地电脑，绝不联网上传，更不会告诉老板</span>
            </div>
          </div>
        )}

        {/* STEP 2: Schedule & Hide Money (Collapsible Rule) */}
        {step === 1 && (
          <div className="space-y-3">
            <h2 className="text-[15px] font-bold tracking-tight px-0.5">作息与防窥设置</h2>

            {/* Shift Schedule */}
            <div className={`${wellClass} rounded-[18px] p-3 space-y-2.5`}>
              <div className="flex items-center justify-between gap-1.5 text-[11.5px]">
                <span className="flex items-center gap-1 font-medium shrink-0">
                  <span>上班时段</span>
                  {isNightShift && (
                    <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-[#e37d3b]/18 text-[#d4692c]">
                      跨夜
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-1">
                  <TimePickerPill
                    value={workStartTime}
                    isDark={isDark}
                    ariaLabel="上班时间"
                    onChange={(val) => onUpdateSettings({ workStartTime: val })}
                  />
                  <span className={`text-[10.5px] ${subText}`}>~</span>
                  <TimePickerPill
                    value={workEndTime}
                    isDark={isDark}
                    ariaLabel="下班时间"
                    onChange={(val) => onUpdateSettings({ workEndTime: val })}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-1.5 text-[11.5px]">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ lunchEnabled: !lunchEnabled })}
                  className={`px-2 py-0.5 rounded-full text-[11px] transition cursor-pointer shrink-0 ${
                    lunchEnabled ? activeChip : chipBg
                  }`}
                >
                  {lunchEnabled ? '午休 · 开' : '无午休'}
                </button>
                {lunchEnabled ? (
                  <div className="flex items-center gap-1">
                    <TimePickerPill
                      value={lunchStartTime}
                      isDark={isDark}
                      ariaLabel="午休开始"
                      onChange={(val) => onUpdateSettings({ lunchStartTime: val })}
                    />
                    <span className={`text-[10.5px] ${subText}`}>~</span>
                    <TimePickerPill
                      value={lunchEndTime}
                      isDark={isDark}
                      ariaLabel="午休结束"
                      onChange={(val) => onUpdateSettings({ lunchEndTime: val })}
                    />
                  </div>
                ) : (
                  <span className={`text-[10.5px] ${subText}`}>已关闭</span>
                )}
              </div>

              {/* Collapsible minimal rule */}
              <div className={`pt-1.5 border-t ${isDark ? 'border-white/8' : 'border-black/6'}`}>
                <button
                  type="button"
                  onClick={() => setShowRule((v) => !v)}
                  className={`w-full flex items-center justify-between text-[11px] cursor-pointer ${subText}`}
                >
                  <span>时段计费说明</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showRule ? 'rotate-180' : ''}`} />
                </button>
                {showRule && (
                  <div className={`mt-1.5 space-y-1 text-[10.5px] ${subText}`}>
                    <div>• 上班内计时计为摸鱼收益</div>
                    <div>• 午休与下班后计时计为加班倒扣</div>
                  </div>
                )}
              </div>
            </div>

            {/* Anti-peeking Hide Money + Boss Key */}
            <div className={`${wellClass} rounded-[18px] p-3 space-y-2.5`}>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold flex items-center gap-1.5">
                    {showMoneyAlways ? (
                      <Eye className="w-3.5 h-3.5 text-[#e37d3b]" />
                    ) : (
                      <EyeOff className="w-3.5 h-3.5 text-[#5ea89b]" />
                    )}
                    <span>隐藏桌面金额</span>
                  </div>
                  <p className={`text-[10.5px] mt-0.5 ${subText}`}>开启后仅悬停显示</p>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ showMoneyAlways: !showMoneyAlways })}
                  className={`px-2.5 py-1.5 rounded-[12px] text-[11px] font-medium shrink-0 transition cursor-pointer ${
                    !showMoneyAlways ? activeChip : chipBg
                  }`}
                >
                  {showMoneyAlways ? '常显' : '已隐藏 ✓'}
                </button>
              </div>

              <div
                className={`flex items-center justify-between gap-2 pt-2 border-t text-[11px] ${
                  isDark ? 'border-white/8' : 'border-black/6'
                }`}
              >
                <span className={`flex items-center gap-1.5 ${subText}`}>
                  <Keyboard className="w-3.5 h-3.5 shrink-0" />
                  <span>老板键一键隐藏</span>
                </span>
                <span className={`px-2 py-0.5 rounded-[8px] font-mono font-semibold text-[11px] shrink-0 ${chipBg}`}>
                  {state.settings.bossKey}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: Concise Controls & Interactions */}
        {step === 2 && (
          <div className="space-y-3">
            <h2 className="text-[15px] font-bold tracking-tight px-0.5">基础操作与看板</h2>

            {/* Concise Dashboard & Controls */}
            <div
              className={`rounded-[16px] p-3 space-y-2 border text-[11.5px] ${
                isDark ? 'bg-[#362a23] border-[#ea8442]/30' : 'bg-[#fff8ee] border-[#e37d3b]/25'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                <BookOpen className="w-3.5 h-3.5 text-[#e37d3b] shrink-0" />
                <span>看板与快捷控制</span>
              </div>
              <div className="space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium shrink-0">打开手账看板</span>
                  <span className={`text-right ${subText}`}>点底部金额 / 右键小猫</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium shrink-0">隐藏 / 显示金额</span>
                  <span className={`text-right ${subText}`}>
                    悬停小猫点 <Eye className="inline w-3 h-3 -mt-0.5 text-[#e37d3b]" /> 图标
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium shrink-0">调整大小</span>
                  <span className={`text-right ${subText}`}>拖右下角 / Ctrl+滚轮</span>
                </div>
              </div>
            </div>

            {/* Ultra-concise 2x2 Interactions */}
            <div className="grid grid-cols-2 gap-2">
              {[
                ['单击小猫', '开始 / 暂停计时'],
                ['单击鱼缸', '逗小鱼'],
                ['划过猫头', '摸摸头'],
                ['按住拖动', '移动桌面位置'],
              ].map(([title, desc]) => (
                <div key={title} className={`${wellClass} rounded-[14px] px-3 py-2.5`}>
                  <div className="text-[12px] font-semibold">{title}</div>
                  <div className={`text-[10.8px] mt-0.5 ${subText}`}>{desc}</div>
                </div>
              ))}
            </div>

            {/* Live Tryout Status */}
            <div
              className={`rounded-[13px] px-3 py-2 text-[11px] flex items-center gap-2 transition ${
                hasTriedClickingCat
                  ? isDark
                    ? 'bg-[#2c4540] text-[#c7f0e9] border border-[#5ea89b]/40'
                    : 'bg-[#e3f4f0] text-[#225c55] border border-[#5ea89b]/35'
                  : wellClass
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  hasTriedClickingCat ? 'bg-[#3cb39c] animate-pulse' : 'bg-[#ea8442] animate-pulse'
                }`}
              />
              <span>
                {hasTriedClickingCat
                  ? `已开始计时，再点「${catName}」可暂停`
                  : `现在可以直接点旁边的「${catName}」试试`}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Navigation CTA Bar */}
      <div className="flex items-center gap-2 pt-2.5 shrink-0">
        {step > 0 && (
          <button
            type="button"
            onClick={() => setStep((s) => (s > 0 ? ((s - 1) as 0 | 1 | 2) : 0))}
            className={`px-3 py-2 rounded-[14px] text-[12px] font-medium flex items-center gap-1 transition cursor-pointer shrink-0 ${chipBg}`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>上一步</span>
          </button>
        )}

        {step < 2 ? (
          <button
            type="button"
            onClick={() => setStep((s) => (s < 2 ? ((s + 1) as 0 | 1 | 2) : 2))}
            className={`flex-1 py-2 px-3 rounded-[14px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${primaryBtn}`}
          >
            <span>下一步</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onFinish}
            className={`flex-1 py-2 px-3 rounded-[14px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${primaryBtn}`}
          >
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>进入手账</span>
          </button>
        )}
      </div>
    </div>
  );
};

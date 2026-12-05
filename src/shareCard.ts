import type { AppState } from './types';
import {
  computeActiveEarned,
  computeTodayNetSlackingSec,
  formatCompactTileMoney,
  formatDuration,
  formatSignedMoney,
  getCatName,
  getHarvestFishCount,
  getHourlyRate,
  getMonthTotals,
  getSessionKind,
} from './store';

const FONT_STACK = '"Segoe UI Variable", "PingFang SC", "Microsoft YaHei UI", "Hiragino Sans GB", sans-serif';
const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawMiniCatBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, isDark: boolean) {
  ctx.save();
  // Soft circular warm medallion
  ctx.beginPath();
  ctx.arc(cx, cy, 14, 0, Math.PI * 2);
  ctx.fillStyle = isDark ? '#3a2f28' : '#f5e7d3';
  ctx.fill();

  // Plump rounded ears
  ctx.fillStyle = '#f89842';
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(cx + sgn * 8.2, cy - 1.2);
    ctx.quadraticCurveTo(cx + sgn * 8.6, cy - 9.8, cx + sgn * 6.0, cy - 9.4);
    ctx.quadraticCurveTo(cx + sgn * 3.0, cy - 8.6, cx + sgn * 1.6, cy - 4.8);
    ctx.closePath();
    ctx.fill();

    // Soft peach inner ear
    ctx.fillStyle = '#ffc9b0';
    ctx.beginPath();
    ctx.moveTo(cx + sgn * 6.8, cy - 2.6);
    ctx.quadraticCurveTo(cx + sgn * 6.9, cy - 7.3, cx + sgn * 5.4, cy - 7.1);
    ctx.quadraticCurveTo(cx + sgn * 3.8, cy - 6.6, cx + sgn * 3.2, cy - 4.4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#f89842';
  }

  // V3 Double Crown Ahoge Tufts (soft rounded cowlick curls)
  ctx.fillStyle = '#ffa248';
  ctx.beginPath();
  ctx.moveTo(cx - 1.4, cy - 5.2);
  ctx.quadraticCurveTo(cx - 3.0, cy - 9.6, cx - 0.3, cy - 10.2);
  ctx.quadraticCurveTo(cx + 0.7, cy - 8.2, cx + 0.5, cy - 5.2);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx + 0.4, cy - 5.4);
  ctx.quadraticCurveTo(cx + 2.5, cy - 8.6, cx + 3.0, cy - 7.2);
  ctx.quadraticCurveTo(cx + 2.0, cy - 5.8, cx + 1.2, cy - 5.0);
  ctx.closePath();
  ctx.fill();

  // V3 Fluffy Double Cheek Fur Tufts (soft plush puffs on left & right)
  ctx.fillStyle = '#fff6e8';
  for (const sgn of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(cx + sgn * 8.4, cy + 1.2, 2.5, 1.5, sgn * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx + sgn * 7.8, cy + 3.3, 2.2, 1.35, sgn * 0.42, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cream plush head
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1.3, 8.7, 7.2, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#fff6e8';
  ctx.fill();

  // Sunny tangerine forehead cap + 3 delicate tabby stripes (high & soft)
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1.3, 8.7, 7.2, 0, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#ffa54d';
  ctx.beginPath();
  ctx.ellipse(cx, cy - 5.2, 9.6, 4.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#e58130';
  ctx.lineWidth = 1.05;
  ctx.lineCap = 'round';
  for (const dx of [-2.3, 0, 2.3]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx, cy - 6.0);
    ctx.lineTo(cx + dx * 0.85, cy - 3.6);
    ctx.stroke();
  }
  ctx.restore();

  // Soft warm peach blush ovals
  ctx.fillStyle = 'rgba(255, 138, 128, 0.56)';
  ctx.beginPath();
  ctx.ellipse(cx - 5.0, cy + 3.1, 2.0, 1.2, 0, 0, Math.PI * 2);
  ctx.ellipse(cx + 5.0, cy + 3.1, 2.0, 1.2, 0, 0, Math.PI * 2);
  ctx.fill();

  // Bright glossy espresso-dark eyes with cute V3 white catchlights
  for (const sgn of [-1, 1]) {
    const ex = cx + sgn * 3.35;
    const ey = cy + 1.1;
    ctx.fillStyle = '#3d251b';
    ctx.beginPath();
    ctx.arc(ex, ey, 1.55, 0, Math.PI * 2);
    ctx.fill();

    // Primary catchlight sparkle
    ctx.fillStyle = '#fffdf8';
    ctx.beginPath();
    ctx.arc(ex - 0.5, ey - 0.55, 0.55, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tiny pink triangle-dot nose + subtle :3 smile
  ctx.fillStyle = '#ff8a82';
  ctx.beginPath();
  ctx.arc(cx, cy + 2.65, 0.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#7b5342';
  ctx.lineWidth = 0.85;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx - 0.95, cy + 3.55, 0.95, 0.15, Math.PI - 0.35);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx + 0.95, cy + 3.55, 0.95, 0.35, Math.PI - 0.15);
  ctx.stroke();
  ctx.restore();
}

export interface ShareCardInput {
  state: AppState;
  year: number;
  monthZeroBased: number;
  nowMs: number;
}

/**
 * Renders a crisp 2x Retina 3:4 portrait Japanese hand-journal receipt card PNG (760 x 1000 px)
 * tailored for Xiaohongshu / WeChat Moments / Jike sharing with zero external dependencies.
 */
export function renderMonthShareCardDataUrl({
  state,
  year,
  monthZeroBased,
  nowMs,
}: ShareCardInput): string {
  const isDark = state.settings.theme === 'dark';
  const dpr = 2;
  const W = 380;

  const { dayMap, monthEarned, activeDays } = getMonthTotals(state, year, monthZeroBased, nowMs);
  const hourlyRate = getHourlyRate(state.settings);
  const coffeePrice = Math.max(1, state.settings.coffeePrice || 28);
  const coffeeCount = Math.max(0, Math.floor(monthEarned / coffeePrice));
  const lostCoffeeCount = Math.floor(Math.abs(monthEarned) / coffeePrice);
  const catName = getCatName(state.settings);
  const harvestFish = getHarvestFishCount(computeTodayNetSlackingSec(state, nowMs));

  // Compute monthly net duration & top 3 tags
  let netMonthSec = 0;
  const tagMap = new Map<string, { sec: number; isOvertime: boolean }>();
  const addTagStat = (tag: string, sec: number, isOvertime: boolean) => {
    const key = isOvertime ? '加班' : tag;
    const prev = tagMap.get(key) || { sec: 0, isOvertime };
    prev.sec += sec;
    tagMap.set(key, prev);
    netMonthSec += isOvertime ? -sec : sec;
  };

  for (const s of state.sessions) {
    const d = new Date(s.start);
    if (d.getFullYear() === year && d.getMonth() === monthZeroBased) {
      addTagStat(s.tag, s.durationSec, getSessionKind(s) === 'overtime');
    }
  }
  if (state.activeSession) {
    const ad = new Date(state.activeSession.start);
    if (ad.getFullYear() === year && ad.getMonth() === monthZeroBased) {
      const { durationSec, kind } = computeActiveEarned(state, nowMs);
      addTagStat(state.activeSession.tag, durationSec, kind === 'overtime');
    }
  }

  const topTags = Array.from(tagMap.entries())
    .sort((a, b) => b[1].sec - a[1].sec)
    .slice(0, 3);

  const firstDay = new Date(year, monthZeroBased, 1);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthZeroBased + 1, 0).getDate();
  const totalCells = startOffset + daysInMonth;
  const numRows = Math.ceil(totalCells / 7);

  // Dynamic height with symmetrical top/bottom card margins for both 5-row and 6-row months
  const cellH = 31;
  const cellGap = 5;
  const calGridH = numRows * cellH + (numRows - 1) * cellGap;
  const tagSectionH = topTags.length > 0 ? 36 : 0;
  const cardH = 228 + calGridH + tagSectionH;
  const H = cardH + 44;

  const canvas = document.createElement('canvas');
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);

  // 1. Cozy soft ambient paper studio backdrop
  const bgGrad = ctx.createLinearGradient(0, 0, W, H);
  if (isDark) {
    bgGrad.addColorStop(0, '#1a1512');
    bgGrad.addColorStop(0.55, '#221c18');
    bgGrad.addColorStop(1, '#17120f');
  } else {
    bgGrad.addColorStop(0, '#f3ece0');
    bgGrad.addColorStop(0.55, '#f8f2e8');
    bgGrad.addColorStop(1, '#ede5d7');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Warm apricot & aqua corner halos
  const halo1 = ctx.createRadialGradient(48, 56, 4, 48, 56, 170);
  halo1.addColorStop(0, isDark ? 'rgba(230,132,67,0.16)' : 'rgba(246,192,155,0.36)');
  halo1.addColorStop(1, 'rgba(246,192,155,0)');
  ctx.fillStyle = halo1;
  ctx.fillRect(0, 0, W, H);

  const halo2 = ctx.createRadialGradient(W - 44, H - 56, 4, W - 44, H - 56, 175);
  halo2.addColorStop(0, isDark ? 'rgba(110,194,189,0.14)' : 'rgba(168,225,220,0.34)');
  halo2.addColorStop(1, 'rgba(168,225,220,0)');
  ctx.fillStyle = halo2;
  ctx.fillRect(0, 0, W, H);

  // 2. Main Hand-Journal Card
  const cx = 22;
  const cy = 22;
  const cw = W - 44;
  ctx.save();
  ctx.shadowColor = isDark ? 'rgba(0,0,0,0.52)' : 'rgba(84,57,36,0.16)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  roundRectPath(ctx, cx, cy, cw, cardH, 24);
  ctx.fillStyle = isDark ? '#261f1b' : '#fcf7ef';
  ctx.fill();
  ctx.restore();

  roundRectPath(ctx, cx, cy, cw, cardH, 24);
  ctx.strokeStyle = isDark ? '#453830' : '#e7d8c5';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const textMain = isDark ? '#f7efe4' : '#3f3027';
  const textSub = isDark ? '#b5a394' : '#8c7766';
  const accentPos = isDark ? '#f6b479' : '#cf6a29';
  const accentNeg = isDark ? '#f092a0' : '#c24d61';
  const dashColor = isDark ? '#44372f' : '#e5d5c1';

  // 3. Header row
  const padX = cx + 18;
  drawMiniCatBadge(ctx, padX + 13, cy + 31, isDark);

  ctx.textBaseline = 'middle';
  ctx.font = `600 14px ${FONT_STACK}`;
  ctx.fillStyle = textMain;
  ctx.fillText(catName, padX + 33, cy + 27);

  ctx.font = `400 10.5px ${FONT_STACK}`;
  ctx.fillStyle = textSub;
  ctx.fillText('本月偷摸账单', padX + 33, cy + 41);

  // Right month badge
  const monthLabel = `${year} 年 ${monthZeroBased + 1} 月`;
  ctx.font = `600 11px ${FONT_STACK}`;
  const pillW = ctx.measureText(monthLabel).width + 20;
  const pillX = cx + cw - 18 - pillW;
  roundRectPath(ctx, pillX, cy + 20, pillW, 24, 12);
  ctx.fillStyle = isDark ? '#352b25' : '#f1e7d8';
  ctx.fill();
  ctx.fillStyle = textMain;
  ctx.textAlign = 'center';
  ctx.fillText(monthLabel, pillX + pillW / 2, cy + 32.5);
  ctx.textAlign = 'left';

  // 4. Hero Summary Ticket Well
  const ticketY = cy + 60;
  const ticketW = cw - 36;
  const ticketH = 74;
  roundRectPath(ctx, padX, ticketY, ticketW, ticketH, 16);
  ctx.fillStyle = isDark ? '#312822' : '#f4ebdd';
  ctx.fill();
  ctx.strokeStyle = isDark ? '#44372f' : '#eadcc9';
  ctx.lineWidth = 1;
  ctx.stroke();

  const isMonthNeg = monthEarned < -0.004;
  ctx.font = `500 10.5px ${FONT_STACK}`;
  ctx.fillStyle = textSub;
  ctx.fillText(isMonthNeg ? '本月共倒贴' : '本月共偷摸', padX + 14, ticketY + 21);

  ctx.font = `700 24px ${FONT_STACK}`;
  ctx.fillStyle = isMonthNeg ? accentNeg : textMain;
  ctx.fillText(formatSignedMoney(monthEarned), padX + 14, ticketY + 48);

  // Dashed divider inside ticket
  const divX = padX + ticketW * 0.54;
  ctx.save();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = dashColor;
  ctx.beginPath();
  ctx.moveTo(divX, ticketY + 14);
  ctx.lineTo(divX, ticketY + ticketH - 14);
  ctx.stroke();
  ctx.restore();

  // Right stats inside ticket
  ctx.textAlign = 'right';
  const statRightX = padX + ticketW - 14;
  ctx.font = `600 13px ${FONT_STACK}`;
  ctx.fillStyle = isMonthNeg ? accentNeg : accentPos;
  const coffeeText = isMonthNeg
    ? lostCoffeeCount > 0
      ? `亏掉 ${lostCoffeeCount} 杯咖啡`
      : '含泪倒贴中'
    : coffeeCount > 0
      ? `白喝 ${coffeeCount} 杯咖啡`
      : activeDays > 0
        ? '攒咖啡中 · 加油摸'
        : '静待开摸';
  ctx.fillText(coffeeText, statRightX, ticketY + 23);

  ctx.font = `400 10.5px ${FONT_STACK}`;
  ctx.fillStyle = textSub;
  ctx.fillText(isMonthNeg ? `苦熬 ${activeDays} 天` : `偷摸 ${activeDays} 天`, statRightX, ticketY + 41);

  const netDurStr =
    netMonthSec < -1
      ? `净倒贴 ${formatDuration(Math.abs(netMonthSec))}`
      : `共偷摸 ${formatDuration(Math.max(0, netMonthSec))}`;
  ctx.fillText(netDurStr, statRightX, ticketY + 56);
  ctx.textAlign = 'left';

  // 5. Calendar Weekday Labels + Ceramic Heatmap Grid
  const calTopY = ticketY + ticketH + 22;
  const colW = (ticketW - cellGap * 6) / 7;

  ctx.font = `500 10.5px ${FONT_STACK}`;
  ctx.fillStyle = textSub;
  ctx.textAlign = 'center';
  WEEKDAYS.forEach((w, i) => {
    ctx.fillText(w, padX + i * (colW + cellGap) + colW / 2, calTopY);
  });

  const gridStartY = calTopY + 14;
  const getTilePalette = (earned: number) => {
    if (earned < -0.004) {
      return isDark ? { bg: '#4f2d36', fg: '#f4b3be' } : { bg: '#f8dce1', fg: '#a33b4f' };
    }
    if (earned <= 0.004) {
      return isDark ? { bg: '#2e2621', fg: '#8d7c6e' } : { bg: '#f4ece0', fg: '#a59180' };
    }
    if (earned < hourlyRate * 0.35) {
      return isDark ? { bg: '#334b49', fg: '#c7eeea' } : { bg: '#ddf2ef', fg: '#2c6d68' };
    }
    if (earned < hourlyRate * 0.85) {
      return isDark ? { bg: '#5c3f2b', fg: '#fde0be' } : { bg: '#fae2c3', fg: '#8d4a1b' };
    }
    return isDark ? { bg: '#7d4733', fg: '#ffece3' } : { bg: '#f5c09b', fg: '#6e2e11' };
  };

  for (let d = 1; d <= daysInMonth; d++) {
    const idx = startOffset + d - 1;
    const col = idx % 7;
    const row = Math.floor(idx / 7);
    const tx = padX + col * (colW + cellGap);
    const ty = gridStartY + row * (cellH + cellGap);
    const key = `${year}-${String(monthZeroBased + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const earned = dayMap.get(key)?.earned || 0;
    const pal = getTilePalette(earned);

    roundRectPath(ctx, tx, ty, colW, cellH, 9);
    ctx.fillStyle = pal.bg;
    ctx.fill();

    ctx.fillStyle = pal.fg;
    ctx.font = `600 10.5px ${FONT_STACK}`;
    const label = formatCompactTileMoney(earned);

    if (label) {
      ctx.fillText(String(d), tx + colW / 2, ty + 11.5);
      ctx.font = `500 ${label.length >= 5 ? 7.8 : 8.5}px ${FONT_STACK}`;
      ctx.fillText(label, tx + colW / 2, ty + 23);
    } else {
      ctx.fillText(String(d), tx + colW / 2, ty + cellH / 2 + 0.5);
    }
  }
  ctx.textAlign = 'left';

  // 6. Top Tag Pills Strip
  let curY = gridStartY + calGridH + 16;
  if (topTags.length > 0) {
    let px = padX;
    ctx.font = `500 10px ${FONT_STACK}`;
    for (const [tag, stat] of topTags) {
      const txt = `${tag} ${stat.isOvertime ? '-' : ''}${formatDuration(stat.sec)}`;
      const tw = ctx.measureText(txt).width + 16;
      if (px + tw > padX + ticketW) break;
      roundRectPath(ctx, px, curY, tw, 22, 11);
      ctx.fillStyle = stat.isOvertime
        ? isDark
          ? '#4f2d36'
          : '#fae2e6'
        : isDark
          ? '#352b25'
          : '#f1e7d8';
      ctx.fill();
      ctx.fillStyle = stat.isOvertime ? accentNeg : textMain;
      ctx.fillText(txt, px + 8, curY + 11.5);
      px += tw + 6;
    }
    curY += 36;
  }

  // 7. Dashed Tear Line + Quiet Signature Footer
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = dashColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padX, curY);
  ctx.lineTo(padX + ticketW, curY);
  ctx.stroke();
  ctx.restore();

  const footY = curY + 21;
  ctx.font = `500 9.8px ${FONT_STACK}`;
  ctx.fillStyle = textSub;
  ctx.fillText(catName === '摸鱼猫' ? 'Moyu Timer · 摸鱼小猫' : `Moyu Timer · ${catName}`, padX, footY);

  ctx.textAlign = 'right';
  ctx.fillText(`小鱼 ×${harvestFish} · 上班偷摸，下班倒贴`, padX + ticketW, footY);
  ctx.textAlign = 'left';

  return canvas.toDataURL('image/png');
}

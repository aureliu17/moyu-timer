# 摸鱼小猫 (Moyu Timer)

一款极简、治愈系 3D 桌宠摸鱼计时器（Windows / Electron + React + Three.js + Blender）。

## 核心特性

- **无缝 3D 治愈小猫 + 磨砂鱼缸**：Blender 雕刻建模与 Cycles 烘焙 AO，头身骨骼解耦、自然颈部截断与柔和阴影。
- **分区微交互**：
  - 单击小猫：直接开始 / 暂停摸鱼（防拖拽误触）。
  - 单击磨砂鱼缸：逗鱼加速游动、激起水波纹与气泡（不打断计时）。
  - 鼠标轻抚猫头：小猫眯眼开心晃头并飘出小爱心 `♡`。
  - 多种自主随机动作（打盹伸懒腰/打哈欠/梦中摇尾、摸鱼双连拍/好奇歪头/左右望风/甩爪子等）。
- **透明区域原生鼠标穿透**：空白画布完全穿透不挡底层窗口与任务栏，支持悬停右下角无级拖拽缩放（75%–145%）与 `Ctrl + 滚轮` 缩放。
- **今日收获鱼缸**：当日摸鱼收益满 ¥5 / ¥15 依次解锁第 2、第 3 条发光伴游小鱼。
- **治愈系单页摸鱼手账本**：暖奶油手账 / 可可夜读双纸色，整合月度热力日历、当日明细、6 款免费盲盒毛色（奶橘/樱粉/抹茶/雾灰/奶牛/炭黑）、随时间柔光氛围灯、可选 Web Audio 轻音效（默认静音）与老板键 `Alt+M`（隐藏时自动停帧省电）。

## 本地开发与打包

```bash
# 安装依赖
npm install

# 开发模式（Vite + Electron）
npm run dev

# 仅构建前端资源
npm run build

# 打包 Windows 独立绿色便携版 .exe
npm run pack:win
```

## 技术栈

- Electron 36 + Vite 6 + React 19 + TypeScript + Tailwind CSS v4
- Three.js + `@react-three/fiber` + `@react-three/drei`
- Blender 5.3（程序化雕刻建模 + 骨骼绑定 + Cycles AO 烘焙）

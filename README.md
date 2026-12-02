<p align="center">
  <img src="build/icon.png" width="96" height="96" alt="Moyu Timer Icon" />
</p>

<h1 align="center">Moyu Timer · 摸鱼小猫</h1>

<p align="center">
  一款极简、治愈系 3D 桌宠摸鱼计时器（Windows · Electron + React + Three.js + Blender）
</p>

---

## 效果预览

| 奶油手账（暖米白纸色） | 盲盒猫猫图鉴（6 款免费毛色 + 拖拽缩放） | 可可夜读（夜间鱼缸柔光小夜灯） |
| :---: | :---: | :---: |
| ![奶油手账](docs/images/cream-journal.png) | ![盲盒猫猫图鉴](docs/images/skins-studio.png) | ![可可夜读](docs/images/cocoa-night.png) |

---

## 核心特性

- **无缝 3D 治愈小猫 + 磨砂鱼缸**：Blender 5.3 程序化体素雕刻与 Cycles AO 烘焙，头身骨骼完全解耦，摇头、歪头、看鼠标时身子与鱼缸稳稳不动。
- **分区微交互**：
  - **单击小猫**：直接开关摸鱼（防拖拽误触）。
  - **单击鱼缸**：逗鱼加速游动、激起双层水波纹与气泡（不打断计时）。
  - **鼠标轻抚猫头**：小猫眯眼享受、轻晃脑袋并飘出小爱心 `♡`。
  - **自主随机事件**：打盹伸大懒腰/打哈欠/梦中摇尾、摸鱼双连拍/盯鱼小连拍/好奇歪头/左右望风/甩水珠等（模块化拆至 `src/petBehaviors.ts`，方便持续扩展）。
- **原生透明区域鼠标穿透**：空白画布 100% 穿透不挡底层应用与任务栏；支持悬停右下角无级拖拽缩放（75%–145%）与 `Ctrl + 滚轮` 缩放。
- **今日收获鱼缸**：默认 1 条珊瑚橘小鱼，当日摸鱼累计满 ¥5 / ¥15 依次游出第 2 条金鱼与第 3 条樱桃粉鱼。
- **治愈系单页摸鱼手账本**：奶油手账 / 可可夜读双纸色，整合月度热力日历、当日明细、6 款免费盲盒毛色（奶橘 / 樱粉 / 抹茶 / 雾灰 / 奶牛 / 炭黑）、随时间自然变光（晴日暖阳 → 蜜桃黄昏 → 深夜夜灯）、可选 Web Audio 轻音效（默认静音）与老板键 `Alt+M`（隐藏时 WebGL 自动停帧，零 GPU 占用）。

---

## 交互速查

| 操作 | 效果 |
| --- | --- |
| 左键单击小猫 | 开始 / 暂停摸鱼 |
| 左键单击磨砂鱼缸 | 逗鱼（不中断当前摸鱼） |
| 鼠标在猫头左右轻抚 | 摸摸头 |
| 按住小猫 / 鱼缸拖动 | 自由移动桌宠（自动贴齐任务栏上方） |
| 悬停拖动右下角小箭头 / `Ctrl + 滚轮` | 无级放大或缩小桌宠（75%–145%） |
| 左键单击底部金额胶囊 / 右键桌宠 | 打开或收起摸鱼手账本 |
| `Alt + M` | 老板键一键隐身 / 恢复（隐藏时自动停帧省电） |

---

## 本地开发与打包

```bash
# 安装依赖
npm install

# 开发模式（Vite + Electron）
npm run dev

# TypeScript 类型检查
npm run typecheck

# 仅构建前端资源
npm run build

# 打包 Windows 免安装绿色便携版 .exe（输出到 release/）
npm run pack:win
```

如需用 Blender 重新生成 3D 骨骼模型与 AO 烘焙贴图：

```bash
blender --background --factory-startup --python blender/build_moyu_v2_prod.py
```

---

## 项目结构

```text
├── blender/
│   ├── build_moyu_v2_prod.py      # Blender 程序化建模、绑骨与 Cycles AO 烘焙脚本
│   └── textures/oak_grain.png     # 橡木托盘木纹贴图
├── build/                         # Windows 应用图标 (.ico / .png)
├── docs/images/                   # README 效果实拍图
├── electron/
│   ├── main.cjs                   # 双透明窗口、鼠标穿透、缩放置顶、托盘与老板键
│   └── preload.cjs                # 安全 IPC 桥接
├── public/models/                 # 导出的 3D 骨骼模型 (.glb) 与烘焙 AO 贴图
└── src/
    ├── components/
    │   ├── MoyuPetScene.tsx       # Three.js / R3F 场景、材质、骨骼驱动与 3D 命中穿透
    │   ├── PetWidget.tsx          # 浮窗交互、悬停微控栏、拖拽缩放与音效触发
    │   └── CalendarLedgerCard.tsx # 奶油手账 / 盲盒猫猫图鉴 / 设置单页卡片
    ├── petBehaviors.ts            # 可扩展的自主宠物行为与随机事件状态机
    ├── lighting.ts                # 随系统时间变化的自然光影预设
    ├── skins.ts                   # 6 款盲盒毛色调色板
    ├── sound.ts                   # 零素材 Web Audio 轻音效合成器
    └── store.ts                   # 薪资换算、记录汇总与持久化逻辑
```

## License

[MIT](LICENSE)

<p align="center">
  <img src="src-tauri/icons/icon.png" width="84" height="84" alt="Moyu Timer" />
</p>

<h1 align="center">Moyu Timer · 摸鱼小猫</h1>

<p align="center">
  一只趴在桌面鱼缸上的 3D 小猫。设好薪资，上班偷闲时点一下它，顺手算算今天白嫖了老板几杯咖啡；下班加班再点它，它会耷拉着耳朵帮你倒扣。
</p>

<p align="center">
  <a href="https://github.com/aureliu17/moyu-timer/releases/latest/download/Moyu-Timer-win-portable.exe"><strong>Windows 绿色版 (6 MB)</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/aureliu17/moyu-timer/releases/latest/download/Moyu-Timer-mac-AppleSilicon.dmg"><strong>macOS Apple Silicon (5 MB)</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/aureliu17/moyu-timer/releases/latest/download/Moyu-Timer-mac-Intel.dmg"><strong>macOS Intel (5 MB)</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/aureliu17/moyu-timer/releases/latest">全部版本</a>
</p>

---

## 预览

| 上班偷摸 · 奶油手账 | 下班加班 · 委屈倒贴 |
| :---: | :---: |
| ![上班偷摸](docs/images/cream-journal.png) | ![加班倒贴](docs/images/overtime-downdown.png) |
| **起名换装 · 来回摸头踩奶** | **可可夜读 · 黑白奶牛猫** |
| ![猫猫换装与摸头](docs/images/skins-studio.png) | ![可可夜读](docs/images/cocoa-night.png) |

---

## 下载使用

底层换成了 Tauri v2，安装包只有 5–6 MB，开着基本不吃内存。

### Windows
- **绿色单文件版（推荐）**：[Moyu-Timer-win-portable.exe](https://github.com/aureliu17/moyu-timer/releases/latest/download/Moyu-Timer-win-portable.exe)（`5.97 MB`，免安装、双击直接跑）
- **安装版**：[Moyu-Timer-win-setup.exe](https://github.com/aureliu17/moyu-timer/releases/latest/download/Moyu-Timer-win-setup.exe)（`5.14 MB`，极老的 Win10 如果缺系统 WebView2，装这个会自动补上）

### macOS
- **Apple Silicon（M1 / M2 / M3 / M4）**：[Moyu-Timer-mac-AppleSilicon.dmg](https://github.com/aureliu17/moyu-timer/releases/latest/download/Moyu-Timer-mac-AppleSilicon.dmg)（`5.12 MB`）
- **Intel 芯片**：[Moyu-Timer-mac-Intel.dmg](https://github.com/aureliu17/moyu-timer/releases/latest/download/Moyu-Timer-mac-Intel.dmg)（`5.24 MB`）
- 拖进「应用程序」后运行，图标常驻在顶部菜单栏，不占 Dock。

> **第一次打开如果被系统拦了**：个人开源小工具没买商业签名证书，Windows 弹蓝窗点「更多信息 → 仍要运行」就行；macOS 若提示「已损坏」或「无法验证开发者」，拖进应用程序后在终端跑一句 `xattr -cr "/Applications/摸鱼小猫.app"` 就能正常打开。代码和 GitHub Actions 打包流程都是公开的，也可以直接拉源码自己编。

---

## 这只猫能干嘛

- **上班偷摸，下班倒贴**：填好月薪 / 日薪 / 时薪和上下班时间（支持午休和跨夜晚班）。上班时点一下小猫，实时跳动「今天偷摸了」多少钱、折合白喝了几杯咖啡；跨过午休或下班点忘关会自动结算。非上班时段点它则切到加班模式，小猫会塌着耳朵一脸委屈，账本实时倒扣。
- **不弹废话，安静待在桌面**：纯手动开关，不监控你的键鼠发呆；透明区域原生鼠标穿透，稳稳停在任务栏上方，平时不会弹出一堆文字气泡打扰干活，音效默认也是静音。
- **起名、换毛色、摸头踩奶**：可以给小猫起自己的名字，6 种毛色（奶橘 / 樱粉 / 抹茶 / 雾灰 / 奶牛 / 炭黑）和奶油 / 可可两套纸色直接随便换，没有付费墙。摸鱼满 20 / 45 分钟鱼缸里会游出新小鱼；鼠标在它头顶来回揉几下会飞机耳踩奶，点鱼缸能逗鱼。
- **本地隐私 + 防社死**：薪资和记录全存在你本机，不联网也不上报。桌面金额可以一键藏起来（悬停才看），按老板键（默认 `Alt + M`，可自己改）瞬间隐身停帧。月底还能一键导出一张不露具体月薪的偷摸账单图。

---

## 顺手操作

| 操作 | 效果 |
| --- | --- |
| 单击小猫 | 开始 / 暂停偷摸（下班后点则进入加班倒扣） |
| 点底部金额 / 右键小猫 | 打开手账面板 |
| 悬停点眼睛图标 | 隐藏 / 显示桌面金额 |
| 单击鱼缸 / 在猫头上来回揉 | 逗鱼 / 摸头踩奶 |
| 拖动小猫 | 挪位置 |
| 拖右下角 / `Ctrl + 滚轮` | 调大小 |
| `Alt + M`（可自定义） | 老板键一键隐身 / 回来 |

---

## 本地开发

需要本机装好 Node.js 20+ 和 Rust 工具链（Windows 另需 VS C++ Build Tools）：

```bash
npm install
npm run dev:tauri        # Tauri v2 开发模式
npm run build:tauri:win  # 打包 Windows 单文件版 + NSIS 安装版
npm run build:tauri:mac  # 打包 macOS .dmg（需在 Mac 上执行）
```

3D 模型和 AO 贴图用 Blender 脚本生成：

```bash
blender --background --factory-startup --python blender/build_moyu_v4_fine.py
```

## 技术栈

Tauri v2 (Rust) · React · TypeScript · Tailwind CSS · Three.js (`@react-three/fiber`) · Blender

## License

[MIT](LICENSE)

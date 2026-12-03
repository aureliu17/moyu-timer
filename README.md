<p align="center">
  <img src="build/icon.png" width="88" height="88" alt="Moyu Timer" />
</p>

<h1 align="center">Moyu Timer · 摸鱼小猫</h1>

<p align="center">
  一款极简 3D 桌面摸鱼计时器。设好薪资，点一下趴在鱼缸上的小猫，实时算算今天带薪摸鱼赚回了多少钱。
</p>

<p align="center">
  <a href="https://github.com/aureliu17/moyu-timer/releases/latest/download/Moyu-Timer-win-fast.zip"><strong>⚡ 下载免解压秒开版 (.zip 推荐)</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/aureliu17/moyu-timer/releases/latest/download/Moyu-Timer-win-portable.exe"><strong>⬇️ 下载单文件便携版 (.exe)</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/aureliu17/moyu-timer/releases/latest">全部版本</a>
</p>

---

## 预览

| 摸鱼手账 | 换装与外观 | 夜间模式 |
| :---: | :---: | :---: |
| ![摸鱼手账](docs/images/cream-journal.png) | ![换装与外观](docs/images/skins-studio.png) | ![夜间模式](docs/images/cocoa-night.png) |

---

## 下载使用（Windows）

- **⚡ 免解压秒开版（推荐）**：[Moyu-Timer-win-fast.zip](https://github.com/aureliu17/moyu-timer/releases/latest/download/Moyu-Timer-win-fast.zip)（解压一次后双击 `摸鱼小猫.exe`，启动更快）
- **⬇️ 单文件便携版**：[Moyu-Timer-win-portable.exe](https://github.com/aureliu17/moyu-timer/releases/latest/download/Moyu-Timer-win-portable.exe)（无需安装，单文件双击即用）

---

## 核心功能

- **摸鱼计时与实时算钱**：设置月薪 / 日薪 / 时薪后，上班时点一下桌面小猫即开始计时，实时跳动今日摸鱼收益与折合咖啡杯数；自动汇总成月度日历热力图、每日明细与自定义摸鱼标签，支持一键导出手账分享图。
- **上班时段与加班倒扣**：自定义上班与午休时间（支持跨夜晚班），忘关计时跨过午休或下班点自动结算；在非上班时段点击小猫则进入加班模式，金额实时倒扣。
- **本地隐私与防社死**：所有薪资与手账记录仅保存在本地电脑，不联网上传；支持隐藏桌面金额（悬停才显示）、自定义老板键（默认 `Alt + M` 一键隐身停帧）与开机自启。
- **3D 桌面小猫陪伴**：纯手动开关、透明区域鼠标穿透、安静停在任务栏上方；摸鱼累计满 20 / 45 分钟会在鱼缸里游出新小鱼；内置 6 款猫猫毛色与奶油 / 可可两套手账纸色，支持自由缩放与随时间变光。

---

## 快捷操作

| 操作 | 效果 |
| --- | --- |
| 单击小猫 | 开始 / 暂停摸鱼（非上班时段算加班倒扣） |
| 点底部金额 / 右键小猫 | 打开手账看板 |
| 悬停点上方眼睛标 | 隐藏 / 显示桌面金额 |
| 单击鱼缸 / 划过猫头 | 逗鱼 / 摸摸头 |
| 拖动小猫 | 移动位置 |
| 拖右下角 / `Ctrl + 滚轮` | 调整大小 |
| `Alt + M`（可自定义） | 老板键一键隐藏 / 显示 |

---

## 本地开发与打包

```bash
npm install
npm run dev       # 开发模式
npm run build     # 构建前端
npm run pack:win  # 打包 Windows 便携版（输出到 release/）
```

如需用 Blender 重新生成 3D 模型与 AO 贴图：

```bash
blender --background --factory-startup --python blender/build_moyu_v4_fine.py
```

## 技术栈

Electron · React · TypeScript · Tailwind CSS · Three.js (`@react-three/fiber`) · Blender

## License

[MIT](LICENSE)

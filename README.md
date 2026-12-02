<p align="center">
  <img src="build/icon.png" width="88" height="88" alt="Moyu Timer" />
</p>

<h1 align="center">Moyu Timer · 摸鱼小猫</h1>

<p align="center">
  一只趴在桌面鱼缸上的 3D 小猫，记录上班摸鱼时间，实时算算今天摸回来了多少钱。
</p>

---

## 预览

| 摸鱼手账 | 毛色与大小 | 夜间模式 |
| :---: | :---: | :---: |
| ![摸鱼手账](docs/images/cream-journal.png) | ![毛色与大小](docs/images/skins-studio.png) | ![夜间模式](docs/images/cocoa-night.png) |

---

## 功能

- **摸鱼计时与手账**：设置月薪 / 日薪 / 时薪后，单击小猫开始或暂停摸鱼，实时显示今日摸鱼金额，按月汇总成日历热力图、每日明细和折合咖啡杯数。
- **小猫互动与小动作**：
  - 点小猫开关摸鱼、点鱼缸逗鱼（连点 3 下鱼群开派对）、划过猫头摸摸头、快速甩动放下会晕头回神。
  - 平时会自己打哈欠、伸懒腰、左右望风；待久了会自己变换状态，到午饭、自定义下班时间以及赚满一杯咖啡时也会触发对应小动画。
- **鱼缸成长与灯光**：当天摸满 ¥5、¥15 依次游出第 2、3 条小鱼；支持随早晚时间自动变光或锁定暖阳。
- **换装与外观**：内置 6 款猫猫毛色（奶橘 / 樱粉 / 抹茶 / 雾灰 / 奶牛 / 炭黑）和奶油 / 可可两套手账纸色，支持自定义摸鱼标签、悬停缩放、金额隐显切换、轻音效与 `Alt + M` 老板键。

---

## 快捷操作

| 操作 | 效果 |
| --- | --- |
| 单击小猫 | 开始 / 暂停摸鱼 |
| 单击鱼缸 | 逗鱼（连点 3 下触发鱼群派对） |
| 抚摸猫头 | 摸摸头 |
| 拖动桌宠 | 移动位置 |
| 悬停拖右下角 / `Ctrl + 滚轮` | 缩放大小（75%–145%） |
| 点底部金额 / 右键桌宠 | 打开手账 |
| `Alt + M` | 隐藏 / 显示 |

---

## 本地运行与打包

```bash
npm install
npm run dev       # 开发模式
npm run build     # 构建前端
npm run pack:win  # 打包 Windows 便携版 .exe（输出到 release/）
```

如需用 Blender 重新生成 3D 模型与 AO 贴图：

```bash
blender --background --factory-startup --python blender/build_moyu_v2_prod.py
```

## 技术栈

Electron · React · TypeScript · Tailwind CSS · Three.js (`@react-three/fiber`) · Blender

## License

[MIT](LICENSE)

# 爆刃竞技狂欢

> 🎮 在线试玩：https://lican937.github.io/baoren-arena/

一款基于 **Phaser 4** 的 2.5D 网格竞技场夺核对战游戏：19×11 格子战场，抢夺中央能量核心带回己方基地得分，结合远程抛弹、近战挥刀、格挡弹反与专属冲刺，先得 3 分者获胜。纯前端静态页面，浏览器直接运行。

## 游戏特色

- **3 种对战模式**：双人对战（2P）、单人挑战（1P vs AI）、三阵营混战（1P vs 2AI）
- **3 档 AI 难度**：简单 / 普通 / 困难，各有独立的反应速度、瞄准抖动与弹反概率
- **4 张对称地图**（另支持随机）：霓虹迷宫、熔岩反应堆、冰霜要塞、虚空枢纽
- **丰富的机关互动**：可破坏掩体箱、连爆油桶、弹跳板、地刺陷阱、成对传送门、加速带、坠落实心块、扫描激光、熔岩陨石雨、移动路径的赛博立柱
- **5 种补给道具**：+1 炸弹、爆炸范围强化、疾风加速、护盾、狂刃强化
- **触屏适配**：移动端自动显示虚拟摇杆与操作按钮
- **程序化音频**：BGM 与全部音效由 Web Audio API 实时合成，不依赖外部音频文件

## 操作方式

| 动作 | P1 红队 · 炎刃 | P2 蓝队 · 霜锋 |
| --- | --- | --- |
| 移动 / 锁向 | `W` `A` `S` `D` | 方向键 `↑` `↓` `←` `→` |
| 远程炸弹 | `F` | `J` 或小键盘 `1` |
| 近战挥刀 | `G` | `K` 或小键盘 `2` |
| 格挡弹反 | `H` | `L` 或小键盘 `3` |
| 专属冲刺 | `空格` | `回车` 或 `右 Shift` |

触屏设备在单人模式下会启用左侧虚拟摇杆 + 右侧「挥刀 / 炸弹 / 格挡 / 冲刺」按钮。

## 游戏规则

- 中央生成**能量核心**，拾取后带回己方基地（红队左侧、蓝队右侧、绿队为上方）即得 1 分，先得 **3 分** 获胜。
- 携带核心时移动速度会略微降低；角色阵亡后会在基地**快速复活**。
- 炸弹只能抛向远处并会越过立柱，爆炸会造成范围伤害与击退。
- 挥刀命中可造成近战伤害与击退；在合适时机按下格挡可以**弹反**来袭攻击并眩晕对手。
- 破坏掩体箱有概率掉落炸弹或补给，油桶会被引爆并连锁爆炸。

## 快速开始

项目是纯静态站点，**无需构建即可直接游玩**（已附带构建好的 `dist/bundle.js`）：

```bash
# 在仓库根目录启动任意静态服务器
python -m http.server 8080
# 然后浏览器打开 http://localhost:8080
```

> 由于浏览器对 `file://` 下的资源加载有限制，请通过本地静态服务器访问，而不是直接双击 `index.html`。

## 从源码构建

```bash
npm install
npm run build      # 使用 esbuild 将 src/main.ts 打包为 dist/bundle.js
npm run typecheck  # 使用 tsc 做类型检查
npm run watch      # 监听源码改动并自动重建（带 sourcemap）
```

## 项目结构

```
.
├── index.html              # 页面入口（加载字体 + dist/bundle.js）
├── dist/
│   └── bundle.js           # 构建产物（含 Phaser 4）
├── src/
│   ├── main.ts             # Phaser 启动与全局调试句柄 window.game
│   ├── types.ts            # 全局类型、数值常量、AI 预设
│   ├── audio.ts            # 程序化 Web Audio 音效 / BGM 合成引擎
│   ├── platform.ts         # 存档统计、触屏覆盖层与外部平台手柄适配
│   ├── entities/
│   │   └── Player.ts       # 玩家实体：移动、武器、冲刺、受击
│   ├── scenes/
│   │   ├── BootScene.ts    # 资源预加载与动画注册
│   │   ├── TitleScene.ts   # 标题页：模式 / 难度 / 地图选择
│   │   └── GameScene.ts    # 对战主场景：回合、计分、HUD、AI 控制
│   └── systems/
│       ├── MapLayouts.ts   # 4 张 19×11 地图布局
│       └── ArenaSystem.ts  # 战场系统：炸弹、机关、道具、核心、事件
├── assets/
│   ├── backgrounds/        # 竞技场地面贴图
│   ├── sprites/            # 2.5D 角色与机关贴图（含 2D 旧版素材）
│   ├── audio/              # 音效 / BGM 素材（当前版本音频由代码合成）
│   └── fonts/              # Chakra Petch、Silkscreen 字体及 OFL 授权
├── LICENSES.txt            # 第三方组件许可
└── LICENSE                 # 本项目开源许可（MIT）
```

## 技术栈

- [TypeScript](https://www.typescriptlang.org/) + [Phaser 4.2.1](https://phaser.io/)
- [esbuild](https://esbuild.github.io/) 打包为单文件 IIFE
- Web Audio API 程序化合成 BGM 与音效

## 开源许可

- 本项目代码以 **MIT License** 开源，详见 [LICENSE](LICENSE)。
- 第三方组件（Phaser 等）许可、字体授权（SIL Open Font License 1.1）见 [LICENSES.txt](LICENSES.txt) 与 [assets/fonts/OFL.txt](assets/fonts/OFL.txt)。

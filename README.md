# Apps · 桌面应用启动器

> **macOS 视觉 · 极致速度 · 完全本地** —— 专为 Windows 打造的轻量级应用启动器。

[![version](https://img.shields.io/badge/version-0.1.0-blue.svg)](https://github.com/yourname/Apps/releases)
[![platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078d4.svg)]()
[![license](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![made-with](https://img.shields.io/badge/made%20with-Tauri%202-orange.svg)](https://tauri.app)

---

## ✨ 为什么选择 Apps

| | |
|---|---|
| ⚡ **极速启动** | 全局快捷键瞬时唤起，输入即搜，结果无需等待 |
| 🎨 **macOS 美学** | 毛玻璃、动态红绿灯、Source List、HUD 浮层 — 移植到 Windows |
| 🧠 **智能匹配** | 多字段权重（名称 × 3 / 分类 × 2 / 路径 × 1），拼音首字母 + 使用频率排序 |
| 🔒 **完全本地** | SQLite 存储、零遥测、零云端、零账号 — 数据完全在你机器上 |
| 💎 **轻量纯净** | 安装包 < 10MB，常驻内存 < 50MB，Rust 性能内核 |
| 🎯 **细节控** | 6 种主题、6 种毛玻璃、键盘导航、圆角/模糊/透明度全可调 |

---

## 📸 界面预览

![image-20260814085550321](README/image-20260814085550321.png)

![image-20260814085612720](README/image-20260814085612720.png)  

<p align="center">
  <em>主窗口（双栏布局 + macOS 视觉）</em>
</p>

| 主窗口 · iOS 主题 | 搜索面板 · 极光主题 | 设置 · 樱花粉主题 |
| :---: | :---: | :---: |
| 双栏分类 + 项目网格 | HUD 居中浮层 · 青蓝绿选中 | 浅色清新 · 玫红选中 |

> 💡 想看更多主题效果？下载后切到「设置 → 外观」实时切换。

---

## 🚀 安装

### 用户安装（推荐）

前往 [Releases](https://github.com/yourname/Apps/releases) 下载最新 `.msi` 或 `.exe` 安装包：

- `Apps_0.1.0_x64-setup.exe` — NSIS 安装器
- `Apps_0.1.0_x64_en-US.msi` — MSI 安装器

双击安装 → 启动 → 默认快捷键立即可用。

### 从源码构建

需要环境：**Node.js ≥ 18**、**Rust ≥ 1.77**、**Microsoft C++ Build Tools**、**WebView2 Runtime**（Win11 已自带）

```bash
# 1. 克隆
git clone https://github.com/yourname/Apps.git
cd Apps

# 2. 安装依赖
npm install

# 3. 启动开发模式（热更新）
npm run tauri dev

# 4. 打包发布版本
npm run tauri build
```

构建产物：`src-tauri/target/release/bundle/`

> ⚠️ 项目固定使用 `npm`（不是 pnpm/yarn）—— package-lock 保证依赖一致。

---

## ⌨️ 快捷键

| 模式 | 组合键 | 功能 |
|---|---|---|
| **单键模式**（默认） | `Ctrl + Alt + Space` | 唤出 / 隐藏搜索面板 |
| | `Ctrl + Shift + Space` | 唤出 / 隐藏主窗口 |
| **双击模式**（可选） | 双击 `Alt` | 唤出搜索面板 |
| | 双击 `Ctrl` | 唤出主窗口 |
| **通用** | `↑ / ↓` | 上下选择 |
| | `Enter` | 启动选中项 |
| | `Esc` | 关闭浮层 |

> 两种模式可在「设置 → 快捷键」实时切换，**立即生效**。

---

## 🎨 6 种主题 · 6 种选中色

所有主题共享相同的布局结构和交互反馈，**只改变视觉样式**：

| 主题 | 设计语言 | 选中色 | 适合 |
|---|---|---|---|
| **极简** | 纯透明 + 细线 | 浅灰半透 | 极简党 |
| **玻璃** | Spotlight 同款 | 系统蓝 | 通用默认 |
| **iOS** | iOS 系统材质 | 纯白半透 | Apple 生态 |
| **极光** | 深蓝紫渐变 + 蓝绿光晕 | 青蓝绿 | 夜猫子 |
| **日落** | 暖紫粉渐变 + 金边 | 金橙 | 白天 / 温馨 |
| **樱花** | 浅粉白 + 粉边 | 粉红玫红 | 浅色桌面 |

每个主题**独立配色**，切换即换整体视觉（背景 + 边框 + 阴影 + 选中色一起变）。

圆角（0-24px）、背景透明度（0.4-1.0）、背景模糊（0-40px）**全部实时可调**。

---

## 🏗 技术栈

```
┌─────────────────────────────────────────────────┐
│  前端  React 19 · TypeScript · Tailwind CSS     │
│        Zustand（状态管理）· Tauri API 2         │
├─────────────────────────────────────────────────┤
│  后端  Rust 1.77+ · Tauri 2.0                   │
│        sqlx（SQLite）· Win32 API · PowerShell   │
│        LL keyboard hook（双击模式）             │
├─────────────────────────────────────────────────┤
│  构建  Vite 8 · Cargo · npm                     │
│  平台  Windows 10 / 11                          │
└─────────────────────────────────────────────────┘
```

### 关键模块

- **双击修饰键检测** — `WH_KEYBOARD_LL` 钩子 + 350ms 时间窗 + down/up 配对验证
- **前台锁定绕过** — 临时 `setAlwaysOn_top(true→false)` 解决 Windows Hide 后 show 不抢前台的 bug
- **拼音首字母匹配** — `拼音+首字母`双索引排序，键入 `b` 即可找「必剪」
- **6 主题独立选中色** — `selectionBg/Text` 注入到每主题的 `getStyleProps`，切主题不重置
- **DB 兼容老版本** — Rust enum `serde(alias)` 兼容旧值，老用户升级不崩

---

## 📂 项目结构

```
Apps/
├── src/                    # 前端（React + TS）
│   ├── components/         # 通用 UI
│   │   ├── common/         # ConfirmDialog / EmptyState / SupportAuthor
│   │   ├── macos/          # Titlebar / TrafficLights / Sidebar
│   │   └── ui/             # SegmentedControl
│   ├── features/           # 功能模块
│   │   ├── main-window/    # 主窗口（双栏布局 + 网格/列表切换）
│   │   ├── search/         # 搜索面板（HUD 浮层）
│   │   └── settings/       # 设置窗口（7 个子设置）
│   ├── stores/             # Zustand：app / search / settings / theme
│   ├── services/           # Tauri 调用封装 + windowManager
│   ├── styles/             # tokens / scrollbar / animations
│   └── types/              # TypeScript 类型
├── src-tauri/              # Rust 后端
│   └── src/
│       ├── commands/       # 14 个 Tauri 命令模块
│       ├── services/       # keyboard_hook / file_watcher / tray / app_launcher
│       ├── db/             # SQLite 迁移 + Repository
│       └── models/         # 数据模型 + serde
└── README.md
```

---

## 🗄 数据存储

| 数据 | 位置 |
|---|---|
| 数据库 | `%APPDATA%\com.apps.launcher\apps.db` |
| 图标缓存 | `%APPDATA%\com.apps.launcher\icons\` |
| 自动备份 | `%APPDATA%\com.apps.launcher\backups\` |
| 配置文件 | `%APPDATA%\com.apps.launcher\settings.json` |

> 📦 卸载应用不会自动删除数据 — 重装可恢复。彻底卸载请手动删除上述目录。

---

## � 隐私与安全

- ✅ **零网络请求** — 应用运行不发起任何出站连接
- ✅ **CSP 严格模式** — 默认禁止内联脚本与远程资源
- ✅ **最小权限** — 仅申请必要的系统能力（注册表自启、桌面快捷方式）
- ✅ **可审计** — MIT 协议开源，欢迎审查所有代码
- ✅ **本地优先** — 一切数据在本地 SQLite，无云同步（计划中）

---

## 🐛 常见问题

<details>
<summary><b>Q: 双击模式偶尔按一下就触发？</b></summary>

A: 已在 v0.1.0 修复。LL 钩子加了 350ms 窗口 + down/up 配对验证 + 60ms 最小间隔。Windows 重发的异常 release 事件被过滤。
</details>

<details>
<summary><b>Q: 唤出主窗口后没抢到前台？</b></summary>

A: 已在 v0.1.0 修复。`showAndFocus` 用 `setAlwaysOnTop(true→false)` trick 绕过 Windows 前台锁定机制，短暂置顶期间抢到 Z-order 顶部后立即取消。
</details>

<details>
<summary><b>Q: 搜索框不能拖拽？</b></summary>

A: 主窗口标题栏已可拖拽。搜索框是 HUD 居中浮层，固定位置不参与拖动。
</details>

<details>
<summary><b>Q: 升级后启动崩溃？</b></summary>

A: Rust enum 加了 `#[serde(alias = "spotlight", alias = "terminal", alias = "neon")]` 兼容老值，**静默映射**到 glass，不会崩。
</details>

<details>
<summary><b>Q: 透明度/模糊/圆角滑块不生效？</b></summary>

A: v0.1.0 已修。6 个主题都通过 `applyOpacity/applyOpacityToGradient` 工具响应滑块，设置面板预览与实际搜索框**完全同步**。
</details>

---

## 🛣 路线图

- [ ] macOS / Linux 适配
- [ ] 云同步（可选端到端加密）
- [ ] 插件系统（自定义搜索引擎、工作流）
- [ ] 多语言（英文 / 日文）
- [ ] 便签 / 剪贴板历史等模块

---

## 🤝 贡献

欢迎 PR / Issue / Star ⭐

1. Fork
2. 创建特性分支（`git checkout -b feature/AmazingFeature`）
3. 提交（`git commit -m 'Add AmazingFeature'`）
4. 推送（`git push origin feature/AmazingFeature`）
5. 打开 PR

---

## 📜 许可

[MIT](LICENSE) © 2025 Apps Contributors

---

## 🙏 致谢

- [Tauri](https://tauri.app) — 现代化桌面应用框架
- [React](https://react.dev) — 用户界面库
- [Tailwind CSS](https://tailwindcss.com) — 原子化 CSS
- [Zustand](https://github.com/pmndrs/zustand) — 轻量级状态管理
- [macOS 视觉](https://developer.apple.com/design) — 来自 Apple 设计语言

---

<p align="center">
  <sub>Made with ❤️ · Powered by Tauri 2 + Rust</sub>
</p>

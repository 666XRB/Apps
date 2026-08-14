Apps 桌面启动器 — 开发文档

版本：v1.0

更新日期：2025-07

状态：开发中

目录

项目概述
系统架构设计
项目结构
功能模块详细设计
数据模型设计
UI/UX 设计规范
快捷键系统设计
性能优化策略
开发计划
构建与部署

1. 项目概述

1.1 项目信息

表格
项目	说明
项目名称	Apps
项目定位	macOS 风格桌面应用启动器
目标用户	追求高效桌面管理的 Windows 用户
核心理念	一键启动、分类整理、极速搜索

1.2 项目目标

极速启动：通过快捷键或搜索面板，毫秒级启动任意应用
分类管理：左侧分类 + 右侧项目的双栏布局，清晰组织应用
美观体验：完整的 macOS 设计语言，半透明毛玻璃、Traffic Lights、Source List 等
轻量可靠：基于 Tauri 2.0，安装包 < 10MB，内存占用 < 50MB

1.3 技术栈选择理由

表格
技术	选择理由
Tauri 2.0	相比 Electron 包体小 10 倍以上，内存占用低 5 倍；原生系统 API 支持（全局快捷键、系统托盘、文件操作）
React 18	成熟的 UI 框架，Concurrent Mode 支持流畅动画，生态丰富
TypeScript	类型安全，前后端数据结构一致，重构友好
Vite	极速 HMR，开发体验优秀
Tailwind CSS	原子化 CSS，与 macOS Design Tokens 完美契合，无运行时开销
Zustand	轻量（< 1KB），无 boilerplate，支持中间件（persist/immer）

1.4 与 Dawn Launcher 的差异化

表格
维度	Dawn Launcher	Apps
UI 风格	Windows 原生风格	macOS 设计语言，毛玻璃 + Traffic Lights
技术栈	Electron / C#	Tauri 2.0 + React，包体更小
状态管理	未明确	Zustand + 本地持久化
搜索体验	内嵌搜索	独立 HUD 搜索面板（Alt+Space）
主题	有限主题	完整浅色/深色/跟随系统
开源	闭源	开源

2. 系统架构设计

2.1 整体架构

plaintext
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
┌─────────────────────────────────────────────────────────────────────┐
│                         Apps 应用架构                                │
├─────────────────────────────────────────────────────────────────────┤
│                                                                     │
│  ┌─────────────────────────────────────────────────────────────┐    │
│  │                    前端层 (Webview)                          │    │
│  │                                                             │    │
│  │  ┌──────────┐  ┌──────────────┐  ┌────────────────────┐    │    │
│  │  │  Views   │──│   Zustand    │──│   React 组件树      │    │    │
│  │  │  页面    │  │   Stores     │  │   UI Components    │    │    │
│  │  └──────────┘  └──────┬───────┘  └────────────────────┘    │    │
│  │                       │                                     │    │
│  │              ┌────────▼────────┐                            │    │
│  │              │  Tauri IPC 层   │                            │    │
│  │              │  invoke / event │                            │    │
│  │              └────────┬────────┘                            │    │
│  └───────────────────────┼─────────────────────────────────────┘    │
│                          │                                          │
│  ┌───────────────────────▼─────────────────────────────────────┐    │
│  │                    后端层 (Rust)                             │    │
│  │                                                             │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌───────────┐  │    │
│  │  │ 应用管理  │  │ 文件系统  │  │ 快捷键   │  │ 数据持久化 │  │    │
│  │  │ Commands │  │ Commands │  │ Commands │  │  SQLite    │  │    │
│  │  └──────────┘  └──────────┘  └──────────┘  └───────────┘  │    │
│  │                                                             │    │
│  │  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌───────────┐  │    │
│  │  │ 系统托盘  │  │ 进程管理  │  │ 图标提取  │  │ 全局事件   │  │    │
│  │  │ System   │  │ Process  │  │ Icon     │  │ EventBus   │  │    │
│  │  └──────────┘  └──────────┘  └──────────┘  └───────────┘  │    │
│  └─────────────────────────────────────────────────────────────┘    │
│                                                                     │
└─────────────────────────────────────────────────────────────────────┘



2.2 前端架构

plaintext
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
App
├── MainLayout                    # 主窗口布局（双栏）
│   ├── Titlebar                  # 自定义标题栏
│   │   └── TrafficLights         # 红绿灯组件
│   ├── Sidebar                   # 左侧分类面板
│   │   ├── CategoryList          # 分类列表
│   │   │   └── CategoryItem      # 单个分类项
│   │   └── CategoryActions       # 分类操作（新建/排序/删除）
│   ├── ContentArea               # 右侧内容区
│   │   ├── Toolbar               # 工具栏
│   │   ├── ProjectGrid           # 项目网格/列表视图
│   │   │   └── ProjectCard       # 单个项目卡片
│   │   └── EmptyState            # 空状态提示
│   └── InspectorBar              # 底部状态栏
│
├── SearchPanel                   # 独立搜索窗口（HUD 风格）
│   ├── SearchInput               # 搜索输入框
│   ├── SearchResults             # 搜索结果列表
│   └── SearchItem                # 搜索结果项
│
├── SettingsWindow                # 设置窗口
│   ├── SettingsSidebar           # 设置侧边栏
│   └── SettingsContent           # 设置内容区
│       ├── GeneralSettings       # 通用设置
│       ├── ShortcutSettings      # 快捷键设置
│       ├── AppearanceSettings    # 外观设置
│       └── BackupSettings        # 备份恢复
│
├── ContextMenu                   # 全局右键菜单
├── SheetDialog                   # Sheet 弹窗（添加/编辑）
└── ToastContainer                # 通知提示



状态管理架构（Zustand）

typescript
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
// Store 分片
interface AppStore {
  // 分类状态
  categories: Category[];
  activeCategoryId: string | null;
  // 项目状态
  projects: AppItem[];
  // 搜索状态
  searchQuery: string;
  searchResults: AppItem[];
  // UI 状态
  viewMode: 'grid' | 'list';
  iconSize: 'large' | 'medium' | 'small';
  theme: 'light' | 'dark' | 'system';
  // 设置状态
  settings: Settings;
  // 拖拽状态
  dragState: DragState;
}



Store 分片策略：

表格
Store	职责	持久化
useAppStore	分类、项目、UI 状态	✅ SQLite 同步
useSearchStore	搜索面板状态	❌
useSettingsStore	用户设置	✅ SQLite 同步
useDragStore	拖拽临时状态	❌

2.3 后端架构（Rust 侧模块划分）

plaintext
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
src-tauri/src/
├── main.rs              # 入口，Tauri Builder 配置
├── lib.rs               # 模块注册
├── commands/            # Tauri 命令（前端可调用）
│   ├── mod.rs
│   ├── app_commands.rs      # 应用启动、进程管理
│   ├── category_commands.rs # 分类 CRUD
│   ├── project_commands.rs  # 项目 CRUD
│   ├── scan_commands.rs     # 扫描开始菜单、UWP
│   ├── icon_commands.rs     # 图标提取与缓存
│   ├── search_commands.rs   # 搜索
│   ├── shortcut_commands.rs # 全局快捷键管理
│   └── backup_commands.rs   # 数据备份恢复
├── models/              # 数据模型
│   ├── mod.rs
│   ├── category.rs
│   ├── app_item.rs
│   └── settings.rs
├── services/            # 业务逻辑层
│   ├── mod.rs
│   ├── app_launcher.rs      # 应用启动服务
│   ├── icon_extractor.rs    # 图标提取服务
│   ├── scanner.rs           # 系统扫描服务
│   ├── shortcut_manager.rs  # 快捷键管理服务
│   └── backup_service.rs    # 备份服务
├── db/                  # 数据库层
│   ├── mod.rs
│   ├── migration.rs         # 数据库迁移
│   └── repository.rs        # 数据访问
└── utils/               # 工具函数
    ├── mod.rs
    ├── path_utils.rs        # 路径处理
    └── fs_utils.rs          # 文件系统工具



2.4 前后端通信方案

2.4.1 Tauri Invoke（请求-响应模式）

用于前端主动调用后端获取数据或执行操作：

typescript
1
2
3
4
5
6
7
8
9
// 前端调用示例
import { invoke } from '@tauri-apps/api/core';


// 获取所有分类
const categories = await invoke<Category[]>('get_categories');


// 启动应用
await invoke('launch_app', { itemId: 'xxx' });



2.4.2 Tauri Events（事件推送模式）

用于后端主动通知前端（如文件变化、应用关闭事件）：

typescript
1
2
3
4
5
6
7
8
9
10
11
// 前端监听事件
import { listen } from '@tauri-apps/api/event';


const unlisten = await listen<AppItem>('app-launched', (event) => {
  console.log('应用已启动:', event.payload);
});


// 前端发送事件
import { emit } from '@tauri-apps/api/event';
await emit('search-panel-toggle', { visible: true });



2.4.3 通信方式选择

表格
场景	方式	原因
获取分类列表	invoke	一次性请求
启动应用	invoke	需要知道成功/失败
全局快捷键触发	event	后端主动通知前端
文件系统变化	event	后端监听后推送
搜索面板显隐	event	快捷键触发，后端通知前端
图标提取进度	event	流式进度回调

3. 项目结构

3.1 完整目录结构

plaintext
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
42
43
44
45
46
47
48
49
50
51
52
53
54
55
56
57
58
59
60
61
62
63
64
65
66
67
68
69
70
71
72
73
74
75
76
77
78
79
80
81
82
83
84
85
86
87
88
89
90
91
92
93
94
95
96
97
98
99
100
101
102
103
104
105
106
107
108
109
110
111
112
113
114
115
116
117
118
119
120
121
122
123
124
125
126
127
128
129
130
131
132
133
134
135
136
137
138
139
140
141
142
143
144
145
146
147
148
149
150
151
152
153
154
155
156
157
158
159
160
161
162
apps/
├── src/                            # 前端源码
│   ├── main.tsx                    # React 入口
│   ├── App.tsx                     # 根组件（路由 & 全局布局）
│   ├── vite-env.d.ts               # Vite 类型声明
│   │
│   ├── assets/                     # 静态资源
│   │   ├── icons/                  # 内置图标（SVG）
│   │   │   ├── app-default.svg
│   │   │   ├── folder.svg
│   │   │   ├── url.svg
│   │   │   └── system.svg
│   │   └── images/                 # 图片资源
│   │
│   ├── components/                 # 通用 UI 组件
│   │   ├── ui/                     # 基础 UI 组件
│   │   │   ├── Button.tsx
│   │   │   ├── Input.tsx
│   │   │   ├── Popover.tsx
│   │   │   ├── ContextMenu.tsx
│   │   │   ├── SegmentedControl.tsx
│   │   │   ├── SheetDialog.tsx
│   │   │   ├── Tooltip.tsx
│   │   │   ├── Dropdown.tsx
│   │   │   └── Switch.tsx
│   │   ├── macos/                  # macOS 特有组件
│   │   │   ├── TrafficLights.tsx   # 红绿灯
│   │   │   ├── Titlebar.tsx        # 自定义标题栏
│   │   │   ├── Sidebar.tsx         # 侧边栏容器
│   │   │   ├── SourceList.tsx      # Source List 列表
│   │   │   ├── InspectorBar.tsx    # 底部状态栏
│   │   │   └── HUDPanel.tsx        # HUD 悬浮面板
│   │   └── common/                 # 业务通用组件
│   │       ├── IconImage.tsx       # 图标展示（含缓存）
│   │       ├── DraggableItem.tsx   # 可拖拽项
│   │       ├── DropZone.tsx        # 放置区域
│   │       ├── EmptyState.tsx      # 空状态
│   │       └── Toast.tsx           # 通知提示
│   │
│   ├── features/                   # 功能模块
│   │   ├── main-window/            # 主窗口
│   │   │   ├── MainWindow.tsx
│   │   │   ├── CategoryPanel.tsx
│   │   │   ├── CategoryItem.tsx
│   │   │   ├── CategoryContextMenu.tsx
│   │   │   ├── ProjectGrid.tsx
│   │   │   ├── ProjectCard.tsx
│   │   │   ├── ProjectListItem.tsx
│   │   │   ├── Toolbar.tsx
│   │   │   └── AddProjectDialog.tsx
│   │   │
│   │   ├── search/                 # 搜索模块
│   │   │   ├── SearchPanel.tsx
│   │   │   ├── SearchInput.tsx
│   │   │   ├── SearchResultList.tsx
│   │   │   └── SearchItem.tsx
│   │   │
│   │   ├── settings/               # 设置模块
│   │   │   ├── SettingsWindow.tsx
│   │   │   ├── GeneralSettings.tsx
│   │   │   ├── ShortcutSettings.tsx
│   │   │   ├── AppearanceSettings.tsx
│   │   │   ├── AboutSettings.tsx
│   │   │   └── BackupSettings.tsx
│   │   │
│   │   └── scanner/                # 扫描导入模块
│   │       ├── ScannerDialog.tsx
│   │       ├── ScanResultList.tsx
│   │       └── ImportPreview.tsx
│   │
│   ├── stores/                     # Zustand 状态管理
│   │   ├── useAppStore.ts          # 主应用状态
│   │   ├── useSearchStore.ts       # 搜索状态
│   │   ├── useSettingsStore.ts     # 设置状态
│   │   ├── useDragStore.ts         # 拖拽状态
│   │   └── useThemeStore.ts        # 主题状态
│   │
│   ├── hooks/                      # 自定义 Hooks
│   │   ├── useTauriCommand.ts      # Tauri invoke 封装
│   │   ├── useTauriEvent.ts        # Tauri event 监听
│   │   ├── useDragAndDrop.ts       # 拖拽逻辑
│   │   ├── useKeyboard.ts          # 键盘快捷键
│   │   ├── useDebounce.ts          # 防抖
│   │   └── useVirtualList.ts       # 虚拟列表
│   │
│   ├── services/                   # 前端服务层（封装 Tauri 调用）
│   │   ├── api.ts                  # invoke 封装
│   │   ├── categoryService.ts      # 分类相关 API
│   │   ├── projectService.ts       # 项目相关 API
│   │   ├── scannerService.ts       # 扫描相关 API
│   │   ├── settingsService.ts      # 设置相关 API
│   │   └── backupService.ts        # 备份相关 API
│   │
│   ├── types/                      # TypeScript 类型定义
│   │   ├── category.ts
│   │   ├── app-item.ts
│   │   ├── settings.ts
│   │   ├── events.ts
│   │   └── tauri.d.ts             # Tauri 命令类型声明
│   │
│   ├── styles/                     # 全局样式
│   │   ├── globals.css             # 全局样式入口
│   │   ├── tokens.css              # Design Tokens（CSS 变量）
│   │   ├── scrollbar.css           # 自定义滚动条
│   │   └── animations.css          # 动效定义
│   │
│   └── utils/                      # 工具函数
│       ├── constants.ts            # 常量定义
│       ├── helpers.ts              # 通用工具
│       ├── keyboard.ts             # 快捷键工具
│       └── validator.ts            # 数据校验
│
├── src-tauri/                      # Rust 后端
│   ├── Cargo.toml                  # Rust 依赖
│   ├── tauri.conf.json             # Tauri 配置
│   ├── build.rs                    # 构建脚本
│   ├── icons/                      # 应用图标
│   │   ├── icon.png
│   │   ├── icon.ico
│   │   └── icon.icns
│   └── src/
│       ├── main.rs                 # 入口
│       ├── lib.rs                  # 模块注册 & Builder
│       ├── commands/               # Tauri 命令
│       │   ├── mod.rs
│       │   ├── app_commands.rs
│       │   ├── category_commands.rs
│       │   ├── project_commands.rs
│       │   ├── scan_commands.rs
│       │   ├── icon_commands.rs
│       │   ├── search_commands.rs
│       │   ├── shortcut_commands.rs
│       │   └── backup_commands.rs
│       ├── models/                 # 数据模型
│       │   ├── mod.rs
│       │   ├── category.rs
│       │   ├── app_item.rs
│       │   └── settings.rs
│       ├── services/               # 业务逻辑
│       │   ├── mod.rs
│       │   ├── app_launcher.rs
│       │   ├── icon_extractor.rs
│       │   ├── scanner.rs
│       │   ├── shortcut_manager.rs
│       │   └── backup_service.rs
│       ├── db/                     # 数据库
│       │   ├── mod.rs
│       │   ├── migration.rs
│       │   └── repository.rs
│       └── utils/                  # 工具
│           ├── mod.rs
│           ├── path_utils.rs
│           └── fs_utils.rs
│
├── index.html                      # HTML 入口
├── package.json                    # 前端依赖
├── tsconfig.json                   # TypeScript 配置
├── vite.config.ts                  # Vite 配置
├── tailwind.config.ts              # Tailwind 配置
├── postcss.config.js               # PostCSS 配置
└── README.md



3.2 关键文件说明

表格
文件	用途
src/main.tsx	React 入口，挂载根组件，初始化全局状态
src/App.tsx	根组件，根据窗口类型渲染不同布局
src/styles/tokens.css	macOS Design Tokens，所有颜色、间距、圆角的 CSS 变量
tailwind.config.ts	Tailwind 扩展配置，映射 Design Tokens
src-tauri/src/lib.rs	Tauri Builder 入口，注册所有命令、插件、事件
src-tauri/tauri.conf.json	窗口配置、权限、打包设置
src-tauri/Cargo.toml	Rust 依赖管理

4. 功能模块详细设计

4.1 分类管理模块

功能描述

左侧分类列表（Source List 风格），支持新建、重命名、删除、排序
右键上下文菜单操作
选中分类后右侧显示该分类下的项目
支持拖拽排序分类
内置"全部"和"未分类"两个特殊分类

数据结构

typescript
1
2
3
4
5
6
7
8
9
10
11
12
13
// 分类
interface Category {
  id: string;               // UUID
  name: string;             // 分类名称
  icon: string;             // 图标（emoji 或 icon name）
  color: string;            // 分类颜色（用于指示条）
  sortOrder: number;        // 排序权重
  isBuiltIn: boolean;       // 是否内置分类（全部/未分类）
  itemCount: number;        // 该分类下项目数量
  createdAt: string;        // ISO 时间戳
  updatedAt: string;        // ISO 时间戳
}



核心组件

表格
组件	文件	说明
CategoryPanel	features/main-window/CategoryPanel.tsx	分类面板容器，含列表和操作按钮
CategoryItem	features/main-window/CategoryItem.tsx	单个分类行，支持选中、hover、右键
CategoryContextMenu	features/main-window/CategoryContextMenu.tsx	右键菜单（重命名/删除/排序）
CategoryEditDialog	features/main-window/CategoryEditDialog.tsx	新建/编辑分类的 Sheet Dialog

Tauri Rust 命令

rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
42
43
44
45
46
47
/// 获取所有分类（含排序）
#[tauri::command]
async fn get_categories(state: State<'_, AppState>) -> Result<Vec<Category>, String> {
    // 返回按 sortOrder 排序的分类列表
}


/// 创建分类
#[tauri::command]
async fn create_category(
    state: State<'_, AppState>,
    name: String,
    icon: Option<String>,
    color: Option<String>,
) -> Result<Category, String> {
    // 生成 UUID，设置 sortOrder 为最大值 + 1
}


/// 更新分类
#[tauri::command]
async fn update_category(
    state: State<'_, AppState>,
    id: String,
    name: Option<String>,
    icon: Option<String>,
    color: Option<String>,
) -> Result<Category, String> {
    // 更新指定字段
}


/// 删除分类（分类下项目移入"未分类"）
#[tauri::command]
async fn delete_category(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    // 内置分类不可删除
}


/// 批量更新分类排序
#[tauri::command]
async fn reorder_categories(
    state: State<'_, AppState>,
    ordered_ids: Vec<String>,
) -> Result<(), String> {
    // 按传入顺序更新 sortOrder
}



交互流程

plaintext
1
2
3
4
5
6
7
8
用户操作                          系统响应
─────────                        ─────────
点击分类              ──►  高亮选中态，右侧加载对应项目列表
右键分类              ──►  弹出 ContextMenu（编辑/删除/排序）
点击"新建分类"        ──►  弹出 SheetDialog，输入名称和图标
拖拽分类              ──►  实时排序，松手后调用 reorder_categories
双击分类名            ──►  进入 inline 编辑模式



4.2 项目管理模块

功能描述

支持添加多种类型项目：应用程序（.exe / .lnk / UWP）、文件、文件夹、网址
项目以网格（Grid）或列表（List）形式展示
支持拖拽排序、拖拽添加（从桌面/文件管理器拖入）
双击项目启动应用
右键菜单：启动、编辑、复制路径、删除、设置快捷键
图标大小可调（大 64px / 中 48px / 小 32px）
支持项目锁定（防误删）
支持编组批量启动（一个项目可关联多个路径）

数据结构

typescript
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
// 项目类型
type ItemType = 'application' | 'file' | 'folder' | 'url' | 'uwp';


// 项目
interface AppItem {
  id: string;                  // UUID
  categoryId: string;          // 所属分类 ID
  name: string;                // 显示名称
  type: ItemType;              // 项目类型
  path: string;                // 路径（URL 类型则为网址）
  iconPath: string;            // 图标缓存路径
  iconData: string | null;     // Base64 图标数据（可选）
  arguments: string;           // 启动参数
  workingDir: string;          // 工作目录
  sortOrder: number;           // 排序权重
  isLocked: boolean;           // 是否锁定（防误删）
  isPinned: boolean;           // 是否置顶
  hotkey: string | null;       // 单独快捷键（如 "Ctrl+Alt+1"）
  batchPaths: string[];        // 编组启动的额外路径列表
  createdAt: string;           // ISO 时间戳
  updatedAt: string;           // ISO 时间戳
}



核心组件

表格
组件	文件	说明
ProjectGrid	features/main-window/ProjectGrid.tsx	项目网格视图容器
ProjectCard	features/main-window/ProjectCard.tsx	网格模式下的单个项目卡片
ProjectListItem	features/main-window/ProjectListItem.tsx	列表模式下的单个项目行
Toolbar	features/main-window/Toolbar.tsx	工具栏（视图切换、排序、添加按钮）
AddProjectDialog	features/main-window/AddProjectDialog.tsx	添加项目的 Sheet Dialog
ProjectContextMenu	features/main-window/ProjectContextMenu.tsx	项目右键菜单

Tauri Rust 命令

rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
42
43
44
45
46
47
48
49
50
51
52
53
54
55
56
57
58
59
60
61
62
63
64
65
66
67
68
69
70
71
72
73
74
75
/// 获取指定分类下的所有项目
#[tauri::command]
async fn get_projects(
    state: State<'_, AppState>,
    category_id: Option<String>,
) -> Result<Vec<AppItem>, String> {
    // category_id 为 None 时返回全部
}


/// 添加项目
#[tauri::command]
async fn create_project(
    state: State<'_, AppState>,
    item: CreateProjectPayload,
) -> Result<AppItem, String> {
    // 自动提取图标，生成缩略图缓存
}


/// 批量添加项目
#[tauri::command]
async fn batch_create_projects(
    state: State<'_, AppState>,
    items: Vec<CreateProjectPayload>,
) -> Result<Vec<AppItem>, String> {}


/// 更新项目
#[tauri::command]
async fn update_project(
    state: State<'_, AppState>,
    id: String,
    updates: UpdateProjectPayload,
) -> Result<AppItem, String> {}


/// 删除项目
#[tauri::command]
async fn delete_project(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    // 锁定项目不可删除
}


/// 批量删除项目
#[tauri::command]
async fn batch_delete_projects(
    state: State<'_, AppState>,
    ids: Vec<String>,
) -> Result<u32, String> {
    // 返回成功删除数量
}


/// 批量更新项目排序
#[tauri::command]
async fn reorder_projects(
    state: State<'_, AppState>,
    category_id: String,
    ordered_ids: Vec<String>,
) -> Result<(), String> {}


/// 启动项目
#[tauri::command]
async fn launch_app(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    // 启动应用，支持编组批量启动
}


/// 获取项目文件在资源管理器中的路径（用于复制）
#[tauri::command]
async fn get_item_file_path(
    state: State<'_, AppState>,
    id: String,
) -> Result<String, String> {}



交互流程

plaintext
1
2
3
4
5
6
7
8
9
10
11
12
用户操作                              系统响应
─────────                            ─────────
双击项目卡片               ──►  调用 launch_app，启动应用
右键项目                   ──►  弹出 ContextMenu
拖拽文件到内容区           ──►  检测 drop 事件，解析文件路径，弹出确认添加
拖拽项目卡片               ──►  实时移动位置，松手后更新排序
点击"添加"按钮             ──►  弹出 AddProjectDialog（Sheet 风格）
  ├─ 选择"应用程序"        ──►  打开系统文件选择器（.exe / .lnk）
  ├─ 选择"文件夹"          ──►  打开文件夹选择器
  └─ 选择"网址"            ──►  输入 URL，自动获取标题和 favicon
Ctrl+点击多个项目          ──►  多选模式，底部显示批量操作栏



4.3 搜索模块

功能描述

独立 HUD 搜索面板（半透明悬浮窗），通过 Alt + Space 唤起
支持搜索：项目名称、路径、分类名称
实时模糊搜索（fuzzy match），输入即搜索
搜索结果支持键盘导航（↑↓ 选择，Enter 启动）
支持搜索历史记录

数据结构

typescript
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
// 搜索结果
interface SearchResult {
  item: AppItem;             // 匹配的项目
  score: number;             // 匹配分数（0-100）
  matchField: 'name' | 'path' | 'category';  // 匹配字段
  highlights: number[];      // 匹配字符索引（用于高亮）
}


// 搜索历史
interface SearchHistory {
  id: string;
  query: string;
  timestamp: string;
  selectedItemId: string;    // 最终选择的项目
}



核心组件

表格
组件	文件	说明
SearchPanel	features/search/SearchPanel.tsx	HUD 风格搜索面板
SearchInput	features/search/SearchInput.tsx	搜索输入框（自动聚焦）
SearchResultList	features/search/SearchResultList.tsx	搜索结果列表
SearchItem	features/search/SearchItem.tsx	搜索结果行（含高亮）

Tauri Rust 命令

rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
/// 执行模糊搜索
#[tauri::command]
async fn search_items(
    state: State<'_, AppState>,
    query: String,
    limit: Option<u32>,       // 默认 20
) -> Result<Vec<SearchResult>, String> {
    // 使用 Rust 侧的 fuzzy matcher，匹配 name + path + category_name
}


/// 获取搜索历史
#[tauri::command]
async fn get_search_history(
    state: State<'_, AppState>,
    limit: Option<u32>,       // 默认 10
) -> Result<Vec<SearchHistory>, String> {}


/// 清空搜索历史
#[tauri::command]
async fn clear_search_history(
    state: State<'_, AppState>,
) -> Result<(), String> {}



交互流程

plaintext
1
2
3
4
5
6
7
8
9
10
用户操作                          系统响应
─────────                        ─────────
按下 Alt+Space          ──►  显示搜索面板（居中偏上），输入框自动聚焦
输入关键字              ──►  实时调用 search_items（300ms 防抖）
                          渲染搜索结果，高亮匹配文字
↑ / ↓                   ──►  移动选中项
Enter                   ──►  启动选中项目，关闭搜索面板
Esc                     ──►  关闭搜索面板
点击搜索面板外部        ──►  关闭搜索面板（失去焦点隐藏）



搜索面板窗口配置

搜索面板使用独立的 Tauri 窗口，HUD 风格：

json
1
2
3
4
5
6
7
8
9
10
11
12
13
{
  "label": "search",
  "title": "Apps Search",
  "width": 560,
  "height": 400,
  "resizable": false,
  "decorations": false,
  "transparent": true,
  "alwaysOnTop": true,
  "center": true,
  "visible": false
}



4.4 快捷键系统

功能描述

全局快捷键：Alt+Space（搜索）、Ctrl+Space（主窗口）
每个项目可单独绑定快捷键
快捷键冲突检测与提示
支持快捷键录制（可视化配置）

数据结构

typescript
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
// 全局快捷键配置
interface GlobalShortcut {
  id: string;
  name: string;               // 描述名称
  accelerator: string;        // 快捷键字符串（如 "Alt+Space"）
  action: ShortcutAction;     // 触发动作
  enabled: boolean;
}


// 快捷键动作类型
type ShortcutAction =
  | { type: 'show_search' }
  | { type: 'show_main_window' }
  | { type: 'launch_app'; itemId: string }
  | { type: 'hide_all' };


// 快捷键录制状态
interface ShortcutRecorder {
  isRecording: boolean;
  targetId: string | null;    // 正在录制哪个快捷键
  currentKeys: string;        // 当前按下的组合键
}



Tauri Rust 命令

rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
/// 注册全局快捷键
#[tauri::command]
async fn register_shortcut(
    state: State<'_, AppState>,
    id: String,
    accelerator: String,
) -> Result<(), String> {
    // 使用 tauri-plugin-global-shortcut 注册
}


/// 注销全局快捷键
#[tauri::command]
async fn unregister_shortcut(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {}


/// 检查快捷键是否被占用
#[tauri::command]
async fn check_shortcut_conflict(
    state: State<'_, AppState>,
    accelerator: String,
    exclude_id: Option<String>,
) -> Result<Option<String>, String> {
    // 返回冲突的快捷键描述（如果有）
}


/// 获取所有已注册快捷键
#[tauri::command]
async fn get_all_shortcuts(
    state: State<'_, AppState>,
) -> Result<Vec<GlobalShortcut>, String> {}



快捷键冲突解决策略

内置快捷键优先级最高：Alt+Space 和 Ctrl+Space 不可被覆盖
项目快捷键冲突检测：注册前检查是否已被其他项目占用
系统快捷键避让：注册失败时提示用户（如被系统占用）
启动时自动校验：应用启动时重新注册所有快捷键，失败的标记为"已失效"

4.5 拖拽系统

功能描述

从桌面/文件管理器拖拽文件到应用窗口，自动添加为项目
项目卡片之间拖拽排序
项目拖拽到不同分类
项目拖出到桌面（创建快捷方式）

数据结构

typescript
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
// 拖拽状态
interface DragState {
  isDragging: boolean;
  dragItemId: string | null;          // 正在拖拽的项目 ID
  dragType: 'internal' | 'external';  // 内部拖拽 / 外部文件拖入
  dropTargetId: string | null;        // 放置目标（项目 ID 或分类 ID）
  dropPosition: 'before' | 'after' | 'inside' | null;
}


// 外部拖入的文件信息
interface DroppedFile {
  path: string;
  name: string;
  isDirectory: boolean;
  isExecutable: boolean;   // .exe / .lnk / .msi
}



核心组件

表格
组件	文件	说明
DraggableItem	components/common/DraggableItem.tsx	包装可拖拽项目
DropZone	components/common/DropZone.tsx	放置区域指示器
useDragAndDrop	hooks/useDragAndDrop.ts	拖拽逻辑 Hook

Tauri Rust 命令

rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
/// 在桌面创建快捷方式
#[tauri::command]
async fn create_shortcut_on_desktop(
    state: State<'_, AppState>,
    item_id: String,
) -> Result<String, String> {
    // 在桌面创建 .lnk 文件，返回路径
}


/// 解析拖入的文件路径，判断类型
#[tauri::command]
async fn analyze_dropped_files(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<Vec<DroppedFile>, String> {
    // 分析每个文件：是否为 exe/lnk/目录/url
}



交互流程

plaintext
1
2
3
4
5
6
7
用户操作                              系统响应
─────────                            ─────────
从桌面拖拽 .exe 到窗口     ──►  显示 DropZone 高亮，松手后弹出确认添加
拖拽项目卡片到另一个位置   ──►  显示插入指示线，松手后更新排序
拖拽项目卡片到左侧分类     ──►  分类高亮，松手后移动项目到该分类
拖拽项目卡片到窗口外       ──►  在桌面创建快捷方式



4.6 应用扫描与导入

功能描述

扫描 Windows 开始菜单（.lnk 文件）
扫描 UWP / AppX 应用
扫描桌面快捷方式
扫描结果预览，用户选择导入
自动提取应用图标

数据结构

typescript
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
// 扫描来源
type ScanSource = 'start_menu' | 'desktop' | 'uwp' | 'custom_folder';


// 扫描结果
interface ScanResult {
  name: string;
  path: string;
  iconPath: string;            // 临时图标路径
  type: ItemType;
  isAlreadyImported: boolean;  // 是否已在项目中
  source: ScanSource;
}


// 扫描任务
interface ScanTask {
  id: string;
  source: ScanSource;
  customPath?: string;         // 自定义扫描路径
  status: 'pending' | 'scanning' | 'completed' | 'error';
  results: ScanResult[];
  totalCount: number;
  scannedCount: number;        // 已扫描数量（进度）
}



Tauri Rust 命令

rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
42
43
44
45
46
47
48
49
50
51
52
53
54
/// 扫描开始菜单
#[tauri::command]
async fn scan_start_menu(
    state: State<'_, AppState>,
) -> Result<Vec<ScanResult>, String> {
    // 扫描 %APPDATA%\Microsoft\Windows\Start Menu\Programs
    // 递归遍历 .lnk 文件，解析目标路径和图标
}


/// 扫描桌面快捷方式
#[tauri::command]
async fn scan_desktop(
    state: State<'_, AppState>,
) -> Result<Vec<ScanResult>, String> {
    // 扫描桌面和公共桌面的 .lnk 文件
}


/// 扫描 UWP 应用
#[tauri::command]
async fn scan_uwp_apps(
    state: State<'_, AppState>,
) -> Result<Vec<ScanResult>, String> {
    // 通过 PowerShell 命令获取已安装的 AppX 包
    // Get-AppxPackage | Select Name, InstallLocation, Logo
}


/// 扫描自定义文件夹
#[tauri::command]
async fn scan_custom_folder(
    state: State<'_, AppState>,
    path: String,
) -> Result<Vec<ScanResult>, String> {
    // 递归扫描指定文件夹中的 .exe / .lnk 文件
}


/// 批量导入扫描结果
#[tauri::command]
async fn import_scan_results(
    state: State<'_, AppState>,
    results: Vec<ScanResult>,
    category_id: String,
) -> Result<Vec<AppItem>, String> {
    // 批量创建项目，提取并缓存图标
}


/// 提取文件图标（单个）
#[tauri::command]
async fn extract_icon(
    state: State<'_, AppState>,
    file_path: String,
) -> Result<String, String> {
    // 提取图标并缓存到本地，返回缓存路径
}



4.7 系统托盘

功能描述

应用最小化到系统托盘
托盘右键菜单：显示主窗口 / 搜索 / 设置 / 退出
启动时最小化到托盘
托盘图标双击打开主窗口

Tauri Rust 命令

rust
1
2
3
4
5
6
7
8
9
10
11
12
/// 创建系统托盘（在 lib.rs 初始化时调用，非前端命令）
/// 托盘在 Rust 侧直接管理，无需前端调用
///
/// 托盘菜单项：
/// - "显示主窗口"    → 显示并聚焦主窗口
/// - "搜索"          → 打开搜索面板
/// - "分隔线"
/// - 最近启动的应用（最多 5 个）
/// - "分隔线"
/// - "设置"          → 打开设置窗口
/// - "退出"          → 退出应用



Rust 侧托盘初始化代码

rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
42
43
44
45
46
47
48
49
50
// src-tauri/src/lib.rs 中初始化
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{TrayIconBuilder, MouseButton, MouseButtonState},
};


fn setup_tray(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let show = MenuItemBuilder::with_id("show", "显示主窗口").build(app)?;
    let search = MenuItemBuilder::with_id("search", "搜索").build(app)?;
    let settings = MenuItemBuilder::with_id("settings", "设置").build(app)?;
    let quit = MenuItemBuilder::with_id("quit", "退出").build(app)?;


    let menu = MenuBuilder::new(app)
        .item(&show)
        .item(&search)
        .separator()
        .item(&settings)
        .item(&quit)
        .build()?;


    TrayIconBuilder::new()
        .icon(app.default_window_icon().unwrap().clone())
        .menu(&menu)
        .on_menu_event(|app, event| {
            match event.id().as_ref() {
                "show" => { /* 显示主窗口 */ }
                "search" => { /* 打开搜索面板 */ }
                "settings" => { /* 打开设置窗口 */ }
                "quit" => { app.exit(0); }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let tauri::tray::TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event {
                let app = tray.app_handle();
                if let Some(window) = app.get_window("main") {
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            }
        })
        .build(app)?;


    Ok(())
}



4.8 设置模块

功能描述

独立设置窗口（macOS 风格单栏布局）
设置分类：通用 / 快捷键 / 外观 / 备份 / 关于

数据结构

typescript
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
42
43
44
45
// 全局设置
interface Settings {
  // 通用
  general: GeneralSettings;
  // 快捷键
  shortcuts: ShortcutSettings;
  // 外观
  appearance: AppearanceSettings;
  // 数据
  data: DataSettings;
}


interface GeneralSettings {
  launchAtStartup: boolean;       // 开机自启
  minimizeToTray: boolean;        // 关闭时最小化到托盘
  showInTaskbar: boolean;         // 在任务栏显示
  blurOnLostFocus: boolean;       // 失去焦点时隐藏
  hoverToSwitchCategory: boolean; // 鼠标悬停自动切换分类
  hoverDelay: number;             // 悬停延迟（ms），默认 500
  lockWindowSize: boolean;        // 锁定窗口尺寸
  alwaysOnTop: boolean;           // 窗口置顶
}


interface ShortcutSettings {
  searchShortcut: string;         // 搜索快捷键，默认 "Alt+Space"
  mainWindowShortcut: string;     // 主窗口快捷键，默认 "Ctrl+Space"
  enabledGlobalShortcuts: boolean;// 是否启用全局快捷键
}


interface AppearanceSettings {
  theme: 'light' | 'dark' | 'system';
  iconSize: 'large' | 'medium' | 'small';  // 64 / 48 / 32
  viewMode: 'grid' | 'list';
  sidebarWidth: number;           // 侧边栏宽度，默认 220，范围 160-320
  showInspectorBar: boolean;      // 显示底部状态栏
  animationEnabled: boolean;      // 启用动画
}


interface DataSettings {
  autoBackup: boolean;            // 自动备份
  backupInterval: number;         // 备份间隔（天），默认 7
  lastBackupTime: string | null;  // 上次备份时间
  dataPath: string;               // 数据存储路径
}



核心组件

表格
组件	文件	说明
SettingsWindow	features/settings/SettingsWindow.tsx	设置窗口容器
GeneralSettings	features/settings/GeneralSettings.tsx	通用设置面板
ShortcutSettings	features/settings/ShortcutSettings.tsx	快捷键设置（含录制）
AppearanceSettings	features/settings/AppearanceSettings.tsx	外观设置
BackupSettings	features/settings/BackupSettings.tsx	备份恢复设置
AboutSettings	features/settings/AboutSettings.tsx	关于页面

设置窗口配置

json
1
2
3
4
5
6
7
8
9
10
{
  "label": "settings",
  "title": "Apps - 设置",
  "width": 720,
  "height": 520,
  "resizable": true,
  "decorations": false,
  "visible": false
}



Tauri Rust 命令

rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
/// 获取所有设置
#[tauri::command]
async fn get_settings(
    state: State<'_, AppState>,
) -> Result<Settings, String> {}


/// 更新设置（部分更新）
#[tauri::command]
async fn update_settings(
    state: State<'_, AppState>,
    updates: serde_json::Value,  // 部分 Settings 字段
) -> Result<Settings, String> {
    // 更新后立即生效（如切换主题、修改快捷键等）
}


/// 导出配置为 JSON 文件
#[tauri::command]
async fn export_config(
    state: State<'_, AppState>,
    output_path: String,
) -> Result<(), String> {}


/// 从 JSON 文件导入配置
#[tauri::command]
async fn import_config(
    state: State<'_, AppState>,
    input_path: String,
) -> Result<Settings, String> {}



4.9 数据持久化

功能描述

使用 SQLite 存储所有业务数据（分类、项目、设置、搜索历史）
应用启动时加载数据到 Zustand Store
数据变更时自动同步到 SQLite
支持数据导出/导入（JSON 格式）
图标缓存存储在本地文件系统

数据库 Schema

sql
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
42
43
44
45
46
47
48
49
50
51
52
53
-- 分类表
CREATE TABLE categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '📁',
    color TEXT NOT NULL DEFAULT '#007AFF',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_built_in INTEGER NOT NULL DEFAULT 0,  -- 0=false, 1=true
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);


-- 项目表
CREATE TABLE app_items (
    id TEXT PRIMARY KEY,
    category_id TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('application', 'file', 'folder', 'url', 'uwp')),
    path TEXT NOT NULL,
    icon_path TEXT NOT NULL DEFAULT '',
    icon_data TEXT,
    arguments TEXT NOT NULL DEFAULT '',
    working_dir TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_locked INTEGER NOT NULL DEFAULT 0,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    hotkey TEXT,
    batch_paths TEXT NOT NULL DEFAULT '[]',  -- JSON array
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET DEFAULT
);


-- 设置表（Key-Value）
CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);


-- 搜索历史表
CREATE TABLE search_history (
    id TEXT PRIMARY KEY,
    query TEXT NOT NULL,
    selected_item_id TEXT,
    timestamp TEXT NOT NULL DEFAULT (datetime('now'))
);


-- 索引
CREATE INDEX idx_app_items_category ON app_items(category_id);
CREATE INDEX idx_app_items_sort ON app_items(sort_order);
CREATE INDEX idx_categories_sort ON categories(sort_order);
CREATE INDEX idx_search_history_time ON search_history(timestamp DESC);



数据流设计

plaintext
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
┌──────────┐    写入     ┌───────────┐    同步     ┌──────────┐
│  前端 UI  │ ──────────► │ Zustand   │ ──────────► │  SQLite  │
│  操作    │             │  Store    │            │  数据库   │
└──────────┘             └─────┬─────┘            └──────────┘
                               │
                          订阅变更
                               │
                               ▼
                         ┌───────────┐
                         │ 中间件     │
                         │ persistDB  │
                         └───────────┘


启动流程：
  应用启动 → SQLite 读取数据 → 初始化 Zustand Store → 渲染 UI



Zustand 持久化中间件

typescript
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
42
43
44
45
46
// stores/useAppStore.ts
import { create } from 'zustand';
import { invoke } from '@tauri-apps/api/core';


interface AppStore {
  categories: Category[];
  projects: AppItem[];
  activeCategoryId: string | null;


  // Actions
  loadInitialData: () => Promise<void>;
  addCategory: (category: Category) => void;
  updateCategory: (id: string, updates: Partial<Category>) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  addProject: (project: AppItem) => void;
  updateProject: (id: string, updates: Partial<AppItem>) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
}


export const useAppStore = create<AppStore>((set, get) => ({
  categories: [],
  projects: [],
  activeCategoryId: null,


  loadInitialData: async () => {
    const [categories, projects] = await Promise.all([
      invoke<Category[]>('get_categories'),
      invoke<AppItem[]>('get_projects'),
    ]);
    set({
      categories,
      projects,
      activeCategoryId: categories[0]?.id ?? null,
    });
  },


  updateCategory: async (id, updates) => {
    const updated = await invoke<Category>('update_category', { id, ...updates });
    set(state => ({
      categories: state.categories.map(c => c.id === id ? updated : c),
    }));
  },


  // ... 其他 actions 类似，先调用 Rust 命令，再更新 Store
}));



5. 数据模型设计

5.1 核心数据模型（Rust 侧）

rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
// src-tauri/src/models/category.rs
use serde::{Deserialize, Serialize};
use sqlx::FromRow;


#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Category {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub color: String,
    pub sort_order: i32,
    pub is_built_in: bool,
    pub created_at: String,
    pub updated_at: String,
}


#[derive(Debug, Deserialize)]
pub struct CreateCategoryPayload {
    pub name: String,
    pub icon: Option<String>,
    pub color: Option<String>,
}


#[derive(Debug, Deserialize)]
pub struct UpdateCategoryPayload {
    pub name: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
}



rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
42
43
44
45
46
47
48
49
50
51
52
53
54
55
56
57
58
// src-tauri/src/models/app_item.rs
use serde::{Deserialize, Serialize};
use sqlx::FromRow;


#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct AppItem {
    pub id: String,
    pub category_id: String,
    pub name: String,
    pub item_type: String,     // SQLite 列名为 type
    pub path: String,
    pub icon_path: String,
    pub icon_data: Option<String>,
    pub arguments: String,
    pub working_dir: String,
    pub sort_order: i32,
    pub is_locked: bool,
    pub is_pinned: bool,
    pub hotkey: Option<String>,
    pub batch_paths: String,   // JSON array string
    pub created_at: String,
    pub updated_at: String,
}


#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ItemType {
    Application,
    File,
    Folder,
    Url,
    Uwp,
}


#[derive(Debug, Deserialize)]
pub struct CreateProjectPayload {
    pub category_id: String,
    pub name: String,
    pub item_type: ItemType,
    pub path: String,
    pub arguments: Option<String>,
    pub working_dir: Option<String>,
    pub batch_paths: Option<Vec<String>>,
}


#[derive(Debug, Deserialize)]
pub struct UpdateProjectPayload {
    pub name: Option<String>,
    pub category_id: Option<String>,
    pub path: Option<String>,
    pub arguments: Option<String>,
    pub working_dir: Option<String>,
    pub is_locked: Option<bool>,
    pub is_pinned: Option<bool>,
    pub hotkey: Option<String>,
    pub batch_paths: Option<Vec<String>>,
}



rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
42
43
44
45
46
47
48
49
50
51
52
53
54
55
56
57
58
59
60
61
62
63
64
65
66
67
68
69
70
71
72
73
74
75
76
77
78
79
80
81
82
83
84
85
86
87
88
89
90
91
92
93
94
95
96
// src-tauri/src/models/settings.rs
use serde::{Deserialize, Serialize};


#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    pub general: GeneralSettings,
    pub shortcuts: ShortcutSettings,
    pub appearance: AppearanceSettings,
    pub data: DataSettings,
}


#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeneralSettings {
    pub launch_at_startup: bool,
    pub minimize_to_tray: bool,
    pub show_in_taskbar: bool,
    pub blur_on_lost_focus: bool,
    pub hover_to_switch_category: bool,
    pub hover_delay: u32,
    pub lock_window_size: bool,
    pub always_on_top: bool,
}


#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShortcutSettings {
    pub search_shortcut: String,
    pub main_window_shortcut: String,
    pub enabled_global_shortcuts: bool,
}


#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppearanceSettings {
    pub theme: ThemeMode,
    pub icon_size: IconSize,
    pub view_mode: ViewMode,
    pub sidebar_width: u32,
    pub show_inspector_bar: bool,
    pub animation_enabled: bool,
}


#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DataSettings {
    pub auto_backup: bool,
    pub backup_interval: u32,
    pub last_backup_time: Option<String>,
    pub data_path: String,
}


#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode { Light, Dark, System }


#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum IconSize { Large, Medium, Small }


#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ViewMode { Grid, List }


impl Default for Settings {
    fn default() -> Self {
        Self {
            general: GeneralSettings {
                launch_at_startup: false,
                minimize_to_tray: true,
                show_in_taskbar: true,
                blur_on_lost_focus: false,
                hover_to_switch_category: false,
                hover_delay: 500,
                lock_window_size: false,
                always_on_top: false,
            },
            shortcuts: ShortcutSettings {
                search_shortcut: "Alt+Space".to_string(),
                main_window_shortcut: "Ctrl+Space".to_string(),
                enabled_global_shortcuts: true,
            },
            appearance: AppearanceSettings {
                theme: ThemeMode::System,
                icon_size: IconSize::Medium,
                view_mode: ViewMode::Grid,
                sidebar_width: 220,
                show_inspector_bar: true,
                animation_enabled: true,
            },
            data: DataSettings {
                auto_backup: true,
                backup_interval: 7,
                last_backup_time: None,
                data_path: String::new(), // 运行时设置为 app_data_dir
            },
        }
    }
}



5.2 应用状态

rust
1
2
3
4
5
6
7
8
9
10
// src-tauri/src/lib.rs
use std::sync::Arc;
use tokio::sync::Mutex;


pub struct AppState {
    pub db: sqlx::SqlitePool,
    pub settings: Arc<Mutex<Settings>>,
    pub icon_cache: Arc<Mutex<std::collections::HashMap<String, String>>>,
}



5.3 数据存储方案

表格
数据类型	存储方式	路径
分类数据	SQLite categories 表	{app_data_dir}/apps.db
项目数据	SQLite app_items 表	{app_data_dir}/apps.db
设置数据	SQLite settings 表	{app_data_dir}/apps.db
搜索历史	SQLite search_history 表	{app_data_dir}/apps.db
图标缓存	文件系统	{app_cache_dir}/icons/{hash}.png
备份文件	用户指定路径	用户选择的目录

5.4 数据流设计

plaintext
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
┌────────────────────────────────────────────────────────────┐
│                        数据流                               │
│                                                            │
│  应用启动                                                   │
│    │                                                       │
│    ├─► SQLite 初始化 & 迁移                                 │
│    │                                                       │
│    ├─► 加载 Settings → AppState.settings                    │
│    │                                                       │
│    ├─► 加载 Categories → 前端 Store                         │
│    │                                                       │
│    ├─► 加载 AppItems → 前端 Store                           │
│    │                                                       │
│    └─► 注册全局快捷键                                       │
│                                                            │
│  运行时变更                                                 │
│    │                                                       │
│    ├─► 前端操作 → invoke Rust Command                       │
│    │                   │                                   │
│    │                   ├─► 写入 SQLite                      │
│    │                   │                                   │
│    │                   └─► 返回结果 → 更新 Store             │
│    │                                                       │
│    └─► 设置变更 → invoke update_settings                    │
│                       │                                    │
│                       ├─► 写入 SQLite                       │
│                       └─► emit 事件 → 前端实时响应            │
│                                                            │
└────────────────────────────────────────────────────────────┘



6. UI/UX 设计规范

6.1 macOS 设计 Token 摘要

以下为关键设计参数（完整规范参见 macOS UI 指南原文）：

圆角体系

表格
Token	值	用途
--radius-xs	4px	标签、徽章
--radius-sm	6px	按钮、输入框
--radius-md	8px	卡片、弹窗
--radius-lg	12px	窗口、大卡片
--radius-xl	16px	特大模态框

字体系统

表格
Token	值	用途
--text-xs	11px	辅助文字、标签
--text-sm	12px	次要文字
--text-base	13px	正文（macOS 标准）
--text-md	15px	副标题
--text-lg	17px	标题
--text-xl	20px	大标题

字族：-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "PingFang SC", "Microsoft YaHei", sans-serif

配色系统（核心）

表格
语义	浅色模式	深色模式
内容区背景	#ffffff	#252525
侧边栏背景	rgba(236,236,236,0.8) + blur(20px)	rgba(45,45,45,0.8) + blur(20px)
主文字	#1d1d1f	#f5f5f7
次文字	#424245	#e5e5e7
辅助文字	#86868b	#86868b
分割线	rgba(0,0,0,0.1)	rgba(255,255,255,0.1)
Hover	rgba(0,0,0,0.04)	rgba(255,255,255,0.06)
选中	rgba(0,122,255,0.2)	rgba(0,122,255,0.3)
系统蓝	#007AFF	#0A84FF

6.2 布局方案

采用双栏布局（类似 Finder / Notes）：

plaintext
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
┌──────────────────────────────────────────────────────────┐
│ ● ● ●          Apps                          ─ □ ✕     │  ← Titlebar (28px)
├──────────────┬───────────────────────────────────────────┤
│              │ [≡ 添加 ▼] [▤ 视图] [⚙ 排序]            │  ← Toolbar (44px)
│  📋 全部 (24)│───────────────────────────────────────────│
│  📁 未分类(3)│                                           │
│              │  ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐    │
│  ── 工作 ──  │  │ 🎵   │ │ 📝   │ │ 🌐   │ │ 📊   │    │
│  💼 办公     │  │ 网易  │ │ 记事 │ │ 浏览 │ │ Excel│    │
│  💻 开发     │  └──────┘ └──────┘ └──────┘ └──────┘    │
│              │                                           │
│  ── 生活 ──  │  ┌──────┐ ┌──────┐ ┌──────┐ ┌──────┐    │
│  🎮 娱乐     │  │ 📷   │ │ 🎬   │ │ 💬   │ │ 📧   │    │
│  💬 社交     │  │ 美图  │ │ 视频 │ │ 微信 │ │ 邮件 │    │
│              │  └──────┘ └──────┘ └──────┘ └──────┘    │
│              │                                           │
├──────────────┴───────────────────────────────────────────┤
│ 共 24 个项目 │ 网格视图 │ 图标: 中                      │  ← InspectorBar (24px)
└──────────────────────────────────────────────────────────┘



窗口默认尺寸

表格
窗口	宽度	高度	最小宽度	最小高度
主窗口	820px	560px	640px	400px
搜索面板	560px	400px	固定	固定
设置窗口	720px	520px	640px	460px

6.3 组件清单

表格
组件	描述	macOS 风格要点
TrafficLights	窗口控制按钮	12px 圆点，间距 8px，hover 显示图标
Titlebar	自定义标题栏	28px 高，可拖拽，毛玻璃背景
Sidebar	左侧分类面板	220px 宽，毛玻璃背景，Source List 样式
SourceList	分类列表	分组标题 11px 大写，列表项 28px，选中蓝色+指示条
ProjectGrid	项目网格视图	自适应列数，卡片间距 16px
ProjectCard	项目卡片	图标居中 + 名称，hover 微浮起，双击启动
Toolbar	工具栏	44px 高，Ghost Button，底部分割线
SearchPanel	搜索面板	HUD 风格，半透明，圆角 12px
ContextMenu	右键菜单	Popover 风格，圆角 8px，阴影
SheetDialog	模态对话框	从顶部滑入，spring 动画 300ms
InspectorBar	底部状态栏	24px 高，毛玻璃背景，11px 辅助文字
SegmentedControl	分段控制器	28px 高，选中白色+阴影

6.4 深色/浅色模式方案

css
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
/* tokens.css */
:root {
  /* 浅色模式（默认） */
  --bg-primary: #ffffff;
  --bg-secondary: #f5f5f7;
  --bg-sidebar: rgba(236, 236, 236, 0.8);
  --text-primary: #1d1d1f;
  --text-secondary: #424245;
  --text-tertiary: #86868b;
  --border-primary: rgba(0, 0, 0, 0.1);
  --hover: rgba(0, 0, 0, 0.04);
  --selected: rgba(0, 122, 255, 0.2);
}


[data-theme="dark"] {
  --bg-primary: #252525;
  --bg-secondary: #1e1e1e;
  --bg-sidebar: rgba(45, 45, 45, 0.8);
  --text-primary: #f5f5f7;
  --text-secondary: #e5e5e7;
  --text-tertiary: #86868b;
  --border-primary: rgba(255, 255, 255, 0.1);
  --hover: rgba(255, 255, 255, 0.06);
  --selected: rgba(0, 122, 255, 0.3);
}


/* 跟随系统 */
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg-primary: #252525;
    --bg-secondary: #1e1e1e;
    --bg-sidebar: rgba(45, 45, 45, 0.8);
    --text-primary: #f5f5f7;
    --text-secondary: #e5e5e7;
    --border-primary: rgba(255, 255, 255, 0.1);
    --hover: rgba(255, 255, 255, 0.06);
    --selected: rgba(0, 122, 255, 0.3);
  }
}



6.5 动效规范

表格
场景	时长	缓动函数	说明
Hover 背景变化	150ms	ease-out	列表项、按钮 hover
标准过渡	200ms	ease-in-out	面板切换、折叠展开
Sheet Dialog 入场	300ms	spring (0.34, 1.56, 0.64, 1)	从顶部滑入
搜索面板出现	200ms	ease-out + scale(0.95→1)	缩放淡入
分类切换	200ms	ease-out	内容区淡入淡出
项目卡片点击	100ms	ease-out	scale(0.95) 按压反馈
拖拽占位	150ms	ease-out	其他项目平滑让位

7. 快捷键系统设计

7.1 全局快捷键注册方案

使用 tauri-plugin-global-shortcut 实现全局快捷键：

rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
42
43
44
45
46
47
48
49
50
51
52
53
54
55
56
57
58
59
60
61
62
63
64
65
66
67
68
69
70
71
72
73
74
75
76
77
// Cargo.toml 依赖
// tauri-plugin-global-shortcut = "2"


// src-tauri/src/services/shortcut_manager.rs
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use std::collections::HashMap;


pub struct ShortcutManager {
    /// shortcut_id → accelerator
    registered: HashMap<String, String>,
}


impl ShortcutManager {
    pub fn new() -> Self {
        Self {
            registered: HashMap::new(),
        }
    }


    /// 注册快捷键
    pub fn register(
        &mut self,
        app: &tauri::AppHandle,
        id: &str,
        accelerator: &str,
    ) -> Result<(), String> {
        // 先检查是否冲突
        if self.registered.values().any(|a| a == accelerator) {
            return Err(format!("快捷键 {} 已被占用", accelerator));
        }


        // 注册全局快捷键
        app.global_shortcut()
            .on_shortcut(accelerator, move |_app, _shortcut, event| {
                if event.state == ShortcutState::Pressed {
                    // 发送事件到前端
                    let _ = _app.emit("global-shortcut-triggered", id);
                }
            })
            .map_err(|e| e.to_string())?;


        self.registered.insert(id.to_string(), accelerator.to_string());
        Ok(())
    }


    /// 注销快捷键
    pub fn unregister(
        &mut self,
        app: &tauri::AppHandle,
        id: &str,
    ) -> Result<(), String> {
        if let Some(accelerator) = self.registered.remove(id) {
            app.global_shortcut()
                .unregister(accelerator.as_str())
                .map_err(|e| e.to_string())?;
        }
        Ok(())
    }


    /// 重新注册所有快捷键（设置变更后调用）
    pub fn reregister_all(
        &mut self,
        app: &tauri::AppHandle,
        shortcuts: Vec<(String, String)>, // (id, accelerator)
    ) -> Result<(), String> {
        // 先全部注销
        for id in self.registered.keys().cloned().collect::<Vec<_>>() {
            let _ = self.unregister(app, &id);
        }
        // 重新注册
        for (id, accelerator) in shortcuts {
            let _ = self.register(app, &id, &accelerator);
        }
        Ok(())
    }
}



7.2 应用内快捷键处理

typescript
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
// hooks/useKeyboard.ts
import { useEffect, useCallback } from 'react';


interface KeyBinding {
  key: string;           // 如 "Escape", "Enter", "ArrowDown"
  ctrl?: boolean;
  alt?: boolean;
  shift?: boolean;
  meta?: boolean;
  handler: () => void;
  scope?: 'global' | 'search' | 'settings';  // 生效范围
}


export function useKeyboard(bindings: KeyBinding[]) {
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    for (const binding of bindings) {
      if (
        e.key === binding.key &&
        !!e.ctrlKey === !!binding.ctrl &&
        !!e.altKey === !!binding.alt &&
        !!e.shiftKey === !!binding.shift &&
        !!e.metaKey === !!binding.meta
      ) {
        e.preventDefault();
        binding.handler();
        return;
      }
    }
  }, [bindings]);


  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);
}



应用内快捷键列表

表格
快捷键	作用域	功能
Escape	全局	关闭弹窗 / 取消搜索
Enter	搜索面板	启动选中项目
↑ / ↓	搜索面板	导航搜索结果
↑ / ↓ / ← / →	项目网格	导航项目卡片
Delete	主窗口	删除选中项目
F2	主窗口	重命名选中项目
Ctrl + A	主窗口	全选当前分类项目
Ctrl + ,	全局	打开设置
Ctrl + F	主窗口	聚焦搜索栏
Ctrl + N	主窗口	新建分类

7.3 快捷键冲突解决策略

表格
优先级	类型	示例	处理策略
1（最高）	系统快捷键	Win + E	不可注册，启动时跳过
2	内置全局快捷键	Alt+Space、Ctrl+Space	默认值，用户可修改
3	用户自定义全局	项目快捷键	注册时检测冲突，提示用户
4（最低）	应用内快捷键	Esc、Enter	不与全局快捷键冲突

冲突处理流程：

注册前调用 check_shortcut_conflict 检查
如有冲突，弹出提示："快捷键 XX 已被 YY 占用，是否替换？"
用户确认后注销旧快捷键，注册新快捷键
注册失败（如被系统占用），标记为"已失效"，设置页面显示红色警告

8. 性能优化策略

8.1 启动速度优化

表格
优化项	策略	预期效果
延迟初始化	搜索窗口、设置窗口按需创建，不在启动时创建	减少 200ms
数据懒加载	首次只加载分类列表，选中分类后再加载项目	减少 100ms
SQLite 连接池	使用 sqlx::SqlitePool 保持连接	避免重复打开数据库
图标预加载	启动时异步预加载当前分类的图标（低优先级线程）	首屏无闪烁
Tauri Builder	最小化插件注册，仅加载必要插件	减少初始化时间

目标：冷启动 < 1.5s（从点击到主窗口可见）。

8.2 渲染性能

虚拟滚动

当单个分类下项目超过 50 个时，启用虚拟列表/网格：

typescript
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
// hooks/useVirtualList.ts
import { useState, useMemo, useCallback } from 'react';


interface UseVirtualListOptions {
  itemCount: number;
  itemHeight: number;        // 网格中每项的高度（含间距）
  containerHeight: number;
  overscan?: number;         // 上下额外渲染行数，默认 5
  columns?: number;          // 网格列数，默认 1
}


export function useVirtualList(options: UseVirtualListOptions) {
  const { itemCount, itemHeight, containerHeight, overscan = 5, columns = 1 } = options;


  const [scrollTop, setScrollTop] = useState(0);


  const totalRows = Math.ceil(itemCount / columns);
  const startIndex = Math.max(0, Math.floor(scrollTop / itemHeight) - overscan);
  const endIndex = Math.min(
    totalRows,
    Math.ceil((scrollTop + containerHeight) / itemHeight) + overscan
  );


  const visibleRange = {
    startIndex: startIndex * columns,
    endIndex: Math.min(endIndex * columns, itemCount),
  };


  const totalHeight = totalRows * itemHeight;
  const offsetY = startIndex * itemHeight;


  return {
    visibleRange,
    totalHeight,
    offsetY,
    onScroll: useCallback((e: React.UIEvent<HTMLElement>) => {
      setScrollTop(e.currentTarget.scrollTop);
    }, []),
  };
}



懒加载策略

表格
场景	策略
图标	进入视口时加载，使用 IntersectionObserver
搜索结果	输入 300ms 防抖后请求
分类项目	切换分类时加载，非当前分类不加载
扫描结果	分页加载，每页 100 条

8.3 图标缓存策略

plaintext
1
2
3
4
5
6
7
8
9
10
11
12
13
14
图标提取流程：
  文件路径 → 计算 SHA-256 hash → 检查缓存目录
                                    │
                        ┌─── 命中 ──┤─── 未命中 ───┐
                        │                         │
                   返回缓存路径              提取图标 → 存缓存
                                                   → 返回路径


缓存规则：
  - 缓存路径: {cache_dir}/icons/{hash}.png
  - hash = SHA-256(file_path + file_modified_time)
  - 文件修改后 hash 变化，自动重新提取
  - 缓存大小上限: 500MB，超限 LRU 淘汰



rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
// src-tauri/src/services/icon_extractor.rs
use sha2::{Sha256, Digest};
use std::path::Path;


pub struct IconExtractor {
    cache_dir: std::path::PathBuf,
}


impl IconExtractor {
    /// 获取文件图标（优先缓存）
    pub async fn get_icon(&self, file_path: &str) -> Result<String, String> {
        let cache_key = self.compute_cache_key(file_path)?;
        let cache_path = self.cache_dir.join(format!("{}.png", cache_key));


        // 检查缓存
        if cache_path.exists() {
            return Ok(cache_path.to_string_lossy().to_string());
        }


        // 提取图标（Windows 平台）
        let icon_data = self.extract_from_file(file_path).await?;


        // 写入缓存
        tokio::fs::write(&cache_path, &icon_data).await
            .map_err(|e| e.to_string())?;


        Ok(cache_path.to_string_lossy().to_string())
    }


    fn compute_cache_key(&self, file_path: &str) -> Result<String, String> {
        let metadata = std::fs::metadata(file_path).map_err(|e| e.to_string())?;
        let modified = metadata.modified().map_err(|e| e.to_string())?;
        let input = format!("{}-{:?}", file_path, modified);


        let mut hasher = Sha256::new();
        hasher.update(input.as_bytes());
        let result = hasher.finalize();
        Ok(format!("{:x}", result))
    }
}



8.4 Rust 侧性能考量

表格
考量	策略
图标提取	使用 tokio::task::spawn_blocking 在独立线程池执行，避免阻塞异步运行时
批量操作	使用 SQLite 事务包裹批量写入（BEGIN ... COMMIT）
搜索	使用 rayon 并行搜索，1000+ 项目时优势明显
文件系统扫描	使用 walkdir 高效遍历，设置最大深度限制
数据库查询	预编译 SQL 语句，使用 sqlx::query! 宏确保类型安全

8.5 内存管理

表格
目标	策略
图标内存	限制同时加载的图标数量，离开视口的图标释放
Store 数据	分类切换时，清除非当前分类的项目详情（保留 ID 和基本属性）
搜索面板	关闭时清空搜索结果
缓存清理	定时检查图标缓存大小，LRU 淘汰超过 500MB 的部分

9. 开发计划

9.1 阶段划分

plaintext
1
2
3
4
5
Phase 1          Phase 2          Phase 3          Phase 4          Phase 5
基础框架          核心功能          高级功能          优化打磨          发布准备
(2 周)           (3 周)           (2 周)           (2 周)           (1 周)
────────────────────────────────────────────────────────────────────────────►



9.2 详细里程碑

Phase 1：基础框架（第 1-2 周）

表格
任务	产出	天数
项目初始化（Tauri + React + Vite + TS）	可运行的空窗口	1
Tailwind CSS 配置 + Design Tokens	tokens.css + tailwind.config.ts	1
TrafficLights 组件	窗口控制功能	1
自定义 Titlebar + 拖拽	可拖拽标题栏	1
双栏布局骨架	Sidebar + Content Area	1
SQLite 初始化 + 数据库迁移	apps.db 自动创建	1
基础数据模型 + CRUD 命令	Rust 侧 Category / AppItem CRUD	2
Zustand Store + 数据加载	前端数据流打通	1

里程碑：应用可启动，展示双栏布局，可读写数据库。

Phase 2：核心功能（第 3-5 周）

表格
任务	产出	天数
分类管理（CRUD + 排序）	Source List 分类面板	2
项目管理（添加/编辑/删除）	项目网格展示	2
应用启动（launch_app）	双击启动应用	1
图标提取与缓存	自动显示应用图标	2
搜索面板（HUD 窗口）	Alt+Space 搜索	2
模糊搜索算法	实时搜索结果	1
系统托盘	托盘图标 + 菜单	1
右键菜单	ContextMenu 组件	1
列表/网格视图切换	两种视图模式	1

里程碑：核心功能可用，可添加/分类/启动/搜索应用。

Phase 3：高级功能（第 6-7 周）

表格
任务	产出	天数
全局快捷键系统	Alt+Space / Ctrl+Space 注册	2
项目单独快捷键	每个项目可绑定快捷键	1
拖拽系统（内部排序）	项目拖拽排序	2
外部文件拖入	拖拽文件到窗口添加	1
应用扫描（开始菜单 + 桌面）	扫描结果预览	2
UWP 应用扫描	扫描 UWP 应用	1
设置窗口	完整设置面板	2
数据备份/恢复	导出/导入 JSON	1

里程碑：高级功能完整，快捷键 + 拖拽 + 扫描 + 设置。

Phase 4：优化打磨（第 8-9 周）

表格
任务	产出	天数
虚拟滚动	大数据量流畅展示	2
深色模式完善	全组件深色适配	2
动画效果	过渡、弹跳、淡入淡出	2
性能优化（启动 + 内存）	冷启动 < 1.5s	2
编组批量启动	一键打开多个应用	1
项目锁定功能	防误删保护	0.5
开机自启	注册表/启动项	0.5
关联文件夹映射	实时同步文件夹内容	1
Bug 修复 & 边界处理	稳定性提升	1

里程碑：体验流畅，功能完整，接近可发布状态。

Phase 5：发布准备（第 10 周）

表格
任务	产出	天数
Windows 安装包打包	.msi / .exe 安装程序	1
应用图标设计	icon.ico + 托盘图标	0.5
自动更新机制	Tauri 内置 updater	1
README + 使用文档	项目文档	1
最终测试 & 发布	GitHub Release	1.5

里程碑：发布 v1.0.0。

10. 构建与部署

10.1 开发环境搭建

系统要求

表格
组件	最低版本	说明
Node.js	18+	前端运行时
pnpm	8+	包管理器
Rust	1.75+	Tauri 后端编译
Visual Studio Build Tools	2022	Windows C++ 构建工具
WebView2	已内置	Windows 10/11 自带

安装步骤

bash
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
# 1. 安装 Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh


# 2. 安装 Node.js (推荐使用 fnm)
fnm install 20
fnm use 20


# 3. 安装 pnpm
npm install -g pnpm


# 4. 安装 Visual Studio Build Tools
# 下载 Visual Studio 2022 Build Tools
# 勾选 "Desktop development with C++"


# 5. 克隆项目并安装依赖
git clone https://github.com/your-org/apps.git
cd apps
pnpm install


# 6. 启动开发模式
pnpm tauri dev



10.2 构建命令

bash
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
# 开发模式（热重载）
pnpm tauri dev


# 构建生产版本
pnpm tauri build


# 仅构建前端
pnpm build


# 仅构建 Rust 后端
cd src-tauri && cargo build --release


# 调试 Rust 侧日志
RUST_LOG=debug pnpm tauri dev



10.3 打包配置

jsonc
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
36
37
38
39
40
41
42
43
44
45
46
47
48
49
50
51
52
53
54
55
56
57
58
59
60
61
62
63
64
65
66
67
68
69
70
71
72
73
74
75
// src-tauri/tauri.conf.json
{
  "productName": "Apps",
  "version": "1.0.0",
  "identifier": "com.apps.launcher",
  "build": {
    "frontendDist": "../dist",
    "devUrl": "http://localhost:5173",
    "beforeBuildCommand": "pnpm build",
    "beforeDevCommand": "pnpm dev"
  },
  "app": {
    "windows": [
      {
        "label": "main",
        "title": "Apps",
        "width": 820,
        "height": 560,
        "minWidth": 640,
        "minHeight": 400,
        "decorations": false,
        "transparent": false,
        "center": true,
        "resizable": true
      },
      {
        "label": "search",
        "title": "Apps Search",
        "width": 560,
        "height": 400,
        "decorations": false,
        "transparent": true,
        "alwaysOnTop": true,
        "center": true,
        "resizable": false,
        "visible": false,
        "focus": false
      },
      {
        "label": "settings",
        "title": "Apps - 设置",
        "width": 720,
        "height": 520,
        "minWidth": 640,
        "minHeight": 460,
        "decorations": false,
        "visible": false,
        "resizable": true
      }
    ],
    "security": {
      "csp": "default-src 'self'; img-src 'self' asset: https://asset.localhost; style-src 'self' 'unsafe-inline'"
    }
  },
  "bundle": {
    "active": true,
    "targets": ["msi", "nsis"],
    "icon": [
      "icons/32x32.png",
      "icons/128x128.png",
      "icons/128x128@2x.png",
      "icons/icon.ico"
    ],
    "windows": {
      "msi": {
        "wixLanguage": "zh-CN"
      },
      "nsis": {
        "installerIcon": "icons/icon.ico",
        "installMode": "currentUser"
      }
    }
  }
}



10.4 Tauri 权限配置

jsonc
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
// src-tauri/capabilities/default.json
{
  "identifier": "default",
  "description": "默认权限",
  "windows": ["main", "search", "settings"],
  "permissions": [
    "core:default",
    "core:window:allow-close",
    "core:window:allow-minimize",
    "core:window:allow-maximize",
    "core:window:allow-set-size",
    "core:window:allow-set-position",
    "core:window:allow-show",
    "core:window:allow-hide",
    "core:window:allow-set-focus",
    "core:window:allow-set-always-on-top",
    "core:event:allow-listen",
    "core:event:allow-emit",
    "global-shortcut:default",
    "shell:default"
  ]
}



10.5 Cargo 依赖

toml
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
# src-tauri/Cargo.toml
[package]
name = "apps"
version = "1.0.0"
edition = "2021"


[dependencies]
tauri = { version = "2", features = ["tray-icon"] }
tauri-plugin-shell = "2"
tauri-plugin-global-shortcut = "2"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
sqlx = { version = "0.8", features = ["runtime-tokio", "sqlite"] }
tokio = { version = "1", features = ["full"] }
uuid = { version = "1", features = ["v4"] }
sha2 = "0.10"
walkdir = "2"
win-shortcut = "0.3"
image = "0.25"
fuzzy-matcher = "0.3"
rayon = "1.10"
log = "0.4"
env_logger = "0.11"


[build-dependencies]
tauri-build = { version = "2", features = [] }



10.6 跨平台考量

当前版本优先支持 Windows，后续扩展考虑：

表格
平台	优先级	说明
Windows 10/11	P0（当前）	主目标平台，.exe / .lnk / UWP
macOS	P2	需适配 .app 启动、Dock 菜单、原生菜单栏
Linux	P3	需适配 .desktop 文件、Wayland/X11

跨平台抽象层设计：

rust
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
// src-tauri/src/services/app_launcher.rs
pub trait AppLauncher: Send + Sync {
    /// 启动应用
    fn launch(&self, path: &str, args: &str) -> Result<(), String>;
    /// 提取图标
    fn extract_icon(&self, path: &str) -> Result<Vec<u8>, String>;
    /// 创建快捷方式
    fn create_shortcut(&self, target: &str, link_path: &str) -> Result<(), String>;
}


// Windows 实现
pub struct WindowsLauncher;
impl AppLauncher for WindowsLauncher { /* ... */ }


// 未来: macOS 实现
// pub struct MacLauncher;
// impl AppLauncher for MacLauncher { /* ... */ }



10.7 package.json 核心配置

jsonc
1
2
3
4
5
6
7
8
9
10
11
12
13
14
15
16
17
18
19
20
21
22
23
24
25
26
27
28
29
30
31
32
33
34
35
{
  "name": "apps",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "preview": "vite preview",
    "tauri": "tauri",
    "tauri:dev": "tauri dev",
    "tauri:build": "tauri build"
  },
  "dependencies": {
    "@tauri-apps/api": "^2.0.0",
    "@tauri-apps/plugin-global-shortcut": "^2.0.0",
    "@tauri-apps/plugin-shell": "^2.0.0",
    "react": "^18.3.0",
    "react-dom": "^18.3.0",
    "zustand": "^5.0.0",
    "uuid": "^10.0.0"
  },
  "devDependencies": {
    "@tauri-apps/cli": "^2.0.0",
    "@types/react": "^18.3.0",
    "@types/react-dom": "^18.3.0",
    "@types/uuid": "^10.0.0",
    "@vitejs/plugin-react": "^4.3.0",
    "autoprefixer": "^10.4.0",
    "postcss": "^8.4.0",
    "tailwindcss": "^3.4.0",
    "typescript": "^5.5.0",
    "vite": "^6.0.0"
  }
}



附录

A. 关键第三方库说明

表格
库	用途	备注
tauri	桌面应用框架	v2.0
tauri-plugin-global-shortcut	全局快捷键	Tauri 官方插件
tauri-plugin-shell	Shell 命令执行	启动应用
sqlx	SQLite 数据库	异步驱动，编译时检查
fuzzy-matcher	模糊搜索	Skim 算法
walkdir	文件系统遍历	高效递归扫描
image	图标处理	格式转换、缩放
uuid	ID 生成	v4 随机 UUID
sha2	哈希计算	图标缓存 key
rayon	并行计算	搜索、扫描加速

B. 环境变量

表格
变量	说明	默认值
RUST_LOG	Rust 日志级别	info
VITE_DEV_SERVER_URL	Vite 开发服务器地址	http://localhost:5173

C. 数据目录

表格
目录	路径（Windows）	内容
应用数据	%APPDATA%/com.apps.launcher/	apps.db
图标缓存	%LOCALAPPDATA%/com.apps.launcher/cache/icons/	提取的图标 PNG
日志	%LOCALAPPDATA%/com.apps.launcher/logs/	运行日志

文档结束

本文档覆盖了 Apps 桌面启动器的完整开发方案，包括架构设计、数据模型、UI 规范、功能模块、性能优化和开发计划。开发者可直接按照本文档开始编码实现。
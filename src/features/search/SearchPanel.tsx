/**
 * SearchPanel - HUD 风格搜索面板（Phase 4 增强版）
 *
 * 特性：
 * - 实时响应（轻度防抖 30ms）
 * - 拼音 + 首字母匹配（Rust 端实现）
 * - 多字段权重匹配：name × 3 / pinyin × 4 / 拼音首字母 × 3 / category × 2 / path × 1
 * - 置顶加成 + 最近 7 天使用加分 + 启动次数加成
 * - 空查询时显示「最近使用」和「搜索历史」
 * - **6 种风格可切换**：minimal / glass / ios / aurora / sunset / sakura
 * - **无匹配时按 Enter 兜底 → 用默认浏览器 + 引擎搜索**
 * - 命令行模式：> + 命令 → 调起 cmd / powershell
 * - **上下键在历史里浏览**（cmd-line 风格）
 */
import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { useAppStore } from "../../stores/useAppStore";
import { useSearchStore } from "../../stores/useSearchStore";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { toMessage } from "../../utils/error";
import {
  searchItems,
  addSearchHistory,
  clearSearchHistory,
  type SearchPayload,
  type SearchHit,
  type SearchEmptyPayload,
} from "../../services/searchService";
import { browserSearch, runShellCommand } from "../../services/sysService";
import { getItemIcon } from "../../utils/fallbackIcons";
import type { SearchBoxStyle, AppearanceSettings } from "../../types/settings";
import type { AppItem } from "../../types/app-item";

export function SearchPanel() {
  const { projects } = useAppStore();
  const {
    query,
    selectedIndex,
    setQuery,
    setSelected,
    reset,
  } = useSearchStore();
  const settings = useSettingsStore((s) => s.settings);
  const [payload, setPayload] = useState<SearchPayload>({
    kind: "empty",
    recent: [],
    history: [],
  });
  const [searching, setSearching] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  /** 搜索框外层 div ref —— 用于 focus 时直接修改 boxShadow（避免 React 重渲染） */
  const searchBoxRef = useRef<HTMLDivElement>(null);
  /**
   * 缓存最新 styleProps —— 解决闭包捕获旧值 bug
   * onFocus/onBlur 是 render 时创建的，如果 settings 在用户聚焦期间被改
   * （比如拖透明度滑块），闭包内的 styleProps 还是旧的，blur 还原时会还原成旧值
   * 改为读 ref：每次 render 都同步更新 ref，handler 永远读最新
   */
  const stylePropsRef = useRef<ReturnType<typeof getStyleProps> | null>(null);
  /** 结果区滚动容器 ref —— 选中项 scrollIntoView 必须限制在这个容器内 */
  const resultsRef = useRef<HTMLDivElement>(null);
  const appWindow = getCurrentWindow();

  // ===== 当前风格 =====
  const styleKind: SearchBoxStyle =
    settings.appearance.searchBoxStyle ?? "glass";
  const styleProps = getStyleProps(styleKind, settings.appearance);
  // 同步到 ref，onFocus/onBlur 永远读最新（不被闭包捕获旧值）
  stylePropsRef.current = styleProps;

  // ===== 自动聚焦输入框 =====
  // 之前只挂载时 focus 一次，问题是：
  // 1. 窗口被 hide → show 后焦点不在输入框（用户必须再点击才能输入）
  // 2. 按快捷键快速反复唤出时，React 还没 mount 完，inputRef.current 可能是 null
  // 现在的策略：监听 Tauri 窗口的 focused 事件，**每次获得焦点都重新 focus 输入框**
  // - 首次挂载也聚焦（保证打开就能输入）
  // - 后续被快捷键唤出时也聚焦（不用手动点输入框）
  //
  // 关键：**不调用 reset()**，用户上次输入的内容保留（用户体验更好）
  // - 之前每次 show 都会清空，导致用户正在编辑一半的内容丢失
  // - 现在只清空的场景：用户按 Esc 主动关闭（见 hidePanel 里的 reset()）
  useEffect(() => {
    let unlistenFocus: (() => void) | null = null;

    const tryFocus = () => {
      // 用 setTimeout 0 推到下一个 tick，等 React 渲染完
      // 避免 input 还没 mount 就调用 focus 导致无效
      setTimeout(() => {
        inputRef.current?.focus({ preventScroll: true });
      }, 0);
    };

    // 1. 首次挂载：聚焦
    tryFocus();

    // 2. 监听窗口 focus 事件：每次窗口获得焦点都重新聚焦输入框
    (async () => {
      try {
        unlistenFocus = await appWindow.onFocusChanged(({ payload: focused }) => {
          if (focused) {
            tryFocus();
          }
        });
      } catch (e) {
        console.warn("[SearchPanel] 监听 onFocusChanged 失败:", e);
      }
    })();

    return () => {
      try {
        unlistenFocus?.();
      } catch {
        /* noop */
      }
    };
  }, [appWindow]);

  // ===== 选中项自动滚动到视口内 =====
  // 之前用 ↓ 一直选到底部，选中项被底部提示栏挡住。
  //
  // **关键约束**：搜索框必须固定不动 —— 只能滚"结果区"这个滚动容器，绝不能动外层。
  // 之前用 `el.scrollIntoView()` 会沿 DOM 树向上找**所有**可滚祖先并滚动它们
  // （包括 body / 整个搜索面板），导致搜索框也跟着动。
  //
  // 现在的方案：手动算 scrollTop，只滚 resultsRef 容器：
  // - 如果选中项在容器可视范围内上方之外 → 滚到顶
  // - 如果选中项在容器可视范围下方之外 → 滚到底
  // - 否则不滚（避免抖动）
  // - 加 8px 底部缓冲：选中项不紧贴结果区底部（避免和底栏视觉重叠感）
  useEffect(() => {
    if (selectedIndex < 0) return;
    const BOTTOM_PADDING = 8; // 底部缓冲 px
    const raf = requestAnimationFrame(() => {
      const container = resultsRef.current;
      if (!container) return;
      const el = container.querySelector<HTMLElement>(
        `[data-row-index="${selectedIndex}"]`,
      );
      if (!el) return;

      // 算 el 相对 container 视口的"上下边缘"位置
      const cRect = container.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      const elTop = eRect.top - cRect.top;        // 选中项顶部距容器顶部
      const elBottom = eRect.bottom - cRect.bottom; // 选中项底部距容器底部（负 = 在视口内）

      let nextScrollTop = container.scrollTop;
      if (elTop < 0) {
        // 选中项在容器顶部之上（被滚到上面去了）→ 把它滚到顶部
        nextScrollTop += elTop;
      } else if (elBottom + BOTTOM_PADDING > 0) {
        // 选中项在容器底部之下（被底栏挡住）→ 滚到底 + 留 BOTTOM_PADDING 缓冲
        nextScrollTop += elBottom + BOTTOM_PADDING;
      } else {
        return;
      }
      // 关键：clamp 到 [0, maxScrollTop]，否则可能越界
      const maxScrollTop = container.scrollHeight - container.clientHeight;
      nextScrollTop = Math.max(0, Math.min(nextScrollTop, maxScrollTop));
      container.scrollTo({ top: nextScrollTop, behavior: "smooth" });
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedIndex]);

  // Query 模式解析（提前到 useEffect 之前，让 useEffect 能根据 mode 跳过 searchItems）
  const parsedQuery = parseQuery(query, settings);

  // ===== 失焦自动隐藏：交给 Rust 端统一处理 =====
  // 历史：原本 SearchPanel 自己监听 onFocusChanged，失焦时 hide 自己。
  // 改造：现在 lib.rs::register_blur_hide 已经为所有窗口统一注册了
  //       WindowEvent::Focused(false) → 读 settings.hideSearchOnBlur → hide
  // 这里不再重复监听，避免双重处理导致的竞态。
  // 测试时可以通过「设置 → 失焦时隐藏 → 搜索面板」开关验证。

  // 实时搜索（轻度防抖 30ms：合并连续输入，减少后端 / 拼音转换压力）
  useEffect(() => {
    // ===== 关键：shell / websearch 模式根本不发搜索请求 =====
    // 原因：
    // 1. 节省 IPC + 后端拼音转换开销（user 输入 "g 汗牛充栋" 时，
    //    后端会全表扫描所有 app 找匹配——纯浪费，因为用户已经表明要浏览器搜索）
    // 2. 避免本地 results 跟 websearch 模式冲突：
    //    之前 searchItems("g 汗牛充栋") 会返回"汗牛充栋"这个 app
    //    （"g 汗牛充栋" 字符串本身在某些 app 的 path/category 里命中了），
    //    UI 渲染时 payload.kind === "results" 优先级又高于 websearch，
    //    导致用户看到本地结果而不是 websearch 预览。
    // 现在：直接 setPayload 为空（不会匹配 ResultsView 分支），
    // 让 UI 走 websearch / shell 专属预览。
    if (parsedQuery.mode === "shell" || parsedQuery.mode === "websearch") {
      setPayload({ kind: "empty", recent: [], history: [] });
      setSelected(-1);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      searchItems(query, 20)
        .then((p) => {
          if (cancelled) return;
          setPayload(p);
          // 结果模式：默认选中第一项（让用户能直接按 Enter 启动）
          if (p.kind === "results" && p.results.length > 0) {
            setSelected(0);
          } else if (p.kind === "results") {
            setSelected(-1);
          } else {
            // 空查询模式：不默认选中，等待用户按 ↑/↓
            setSelected(-1);
          }
        })
        .catch((e) => {
          if (cancelled) return;
          console.error("搜索失败:", e);
          setPayload({ kind: "empty", recent: [], history: [] });
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 30);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, projects, settings, setSelected]);

  // 当前可选结果（用于键盘导航）
  const currentResults: SearchHit[] =
    payload.kind === "results" ? payload.results : [];
  const currentEmpty: SearchEmptyPayload | null =
    payload.kind === "empty" ? payload : null;
  const trimmedQuery = query.trim();
  const isInResultsMode = trimmedQuery !== "";

  // ===== 扁平可选数量（用于 ↑/↓ 导航） =====
  // - 结果模式：results.length
  // - 空查询模式：recent.length + history.length（合并"最近使用"+"搜索历史"）
  const totalSelectable = isInResultsMode
    ? currentResults.length
    : (currentEmpty?.recent.length ?? 0) + (currentEmpty?.history.length ?? 0);

  // Query 模式解析已提前到 useEffect 之前（见 line 64）
  // 这里直接引用，避免重复调用

  // ===== 统一 ↑/↓ 导航（Spotlight 风格） =====
  // 不管是 results 还是 empty，都用同一个 selectedIndex 在扁平列表里导航
  // - ↑：当前 -1，最小到 0（不进入"焦点在输入框"）
  // - ↓：当前 +1，最大到 totalSelectable-1
  // - 从 -1 按 ↓ → 跳到 0（让用户第一下 ↓ 就能选中第一项）
  // - 用户输入字符 → selectedIndex 重置为 -1（取消高亮，回到"准备搜索"状态）
  const moveFlat = (delta: number) => {
    if (totalSelectable === 0) return;
    if (delta > 0) {
      // ↓：从 -1 起步，往下走
      const next =
        selectedIndex < 0
          ? 0
          : Math.min(totalSelectable - 1, selectedIndex + delta);
      setSelected(next);
    } else {
      // ↑：上走，最低到 0（不进入 -1，避免"焦点在输入框"的歧义）
      const next = Math.max(0, selectedIndex + delta);
      setSelected(next);
    }
  };

  // 用户主动输入时：取消高亮，回到"准备搜索"状态
  // 这是 Spotlight 风格 —— 看到用户开始打字，列表项高亮就消失
  const handleInputChange = (val: string) => {
    setQuery(val);
    setSelected(-1);
  };

  // 浏览器兜底搜索（无匹配时）
  const fallbackToBrowser = async (engineKey?: string) => {
    if (!trimmedQuery || parsedQuery.mode !== "normal") return;
    try {
      await browserSearch(trimmedQuery, engineKey);
      addSearchHistory(trimmedQuery).catch(() => {});
      await appWindow.hide();
      reset();
    } catch (err) {
      window.alert(`浏览器搜索失败：${toMessage(err)}`);
    }
  };

  // Shell 命令执行
  const executeShell = async () => {
    if (parsedQuery.mode !== "shell") return;
    try {
      await runShellCommand(parsedQuery.command);
      addSearchHistory(trimmedQuery).catch(() => {});
      await appWindow.hide();
      reset();
    } catch (err) {
      window.alert(`执行命令失败：${toMessage(err)}`);
    }
  };

  // 引擎搜索
  const executeWebSearch = async () => {
    if (parsedQuery.mode !== "websearch") return;
    try {
      await browserSearch(parsedQuery.query, parsedQuery.engineKey);
      addSearchHistory(trimmedQuery).catch(() => {});
      await appWindow.hide();
      reset();
    } catch (err) {
      window.alert(`搜索失败：${toMessage(err)}`);
    }
  };

  // 隐藏窗口
  const hidePanel = async () => {
    await appWindow.hide();
    reset();
  };

  // ===== 启动当前扁平选中项 =====
  // - 结果模式：直接拿 results[selectedIndex]
  // - 空查询模式：可能是 recent[selectedIndex] 也可能是 history[selectedIndex - recent.length]
  const launchSelected = async (): Promise<boolean> => {
    if (selectedIndex < 0 || totalSelectable === 0) return false;
    if (isInResultsMode) {
      const target = currentResults[selectedIndex];
      if (target) {
        addSearchHistory(trimmedQuery, target.item.id).catch(() => {});
        try {
          await invoke("launch_app", { id: target.item.id });
          await hidePanel();
          return true;
        } catch (err) {
          window.alert(`启动失败：${toMessage(err)}`);
        }
      }
    } else if (currentEmpty) {
      const recentCount = currentEmpty.recent.length;
      if (selectedIndex < recentCount) {
        // 命中"最近使用"
        const item = currentEmpty.recent[selectedIndex].item;
        addSearchHistory("", item.id).catch(() => {});
        try {
          await invoke("launch_app", { id: item.id });
          await hidePanel();
          return true;
        } catch (err) {
          window.alert(`启动失败：${toMessage(err)}`);
        }
      } else {
        // 命中"搜索历史"：把 query 填回输入框，让用户继续编辑或直接按 Enter 搜索
        const h = currentEmpty.history[selectedIndex - recentCount];
        if (h) {
          setQuery(h.query);
          setSelected(-1);
          // 强制聚焦回输入框
          requestAnimationFrame(() => inputRef.current?.focus());
          return true;
        }
      }
    }
    return false;
  };

  // 键盘处理
  useEffect(() => {
    const handler = async (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        await hidePanel();
        return;
      }

      if (e.key === "ArrowDown") {
        e.preventDefault();
        moveFlat(+1);
        return;
      }

      if (e.key === "ArrowUp") {
        e.preventDefault();
        moveFlat(-1);
        return;
      }

      if (e.key === "Enter") {
        e.preventDefault();

        // 1. 有高亮项 → 启动/填充
        if (await launchSelected()) {
          return;
        }

        // 2. 选中位置为 -1（焦点在输入框）→ 走模式判断
        if (trimmedQuery === "") return;

        if (parsedQuery.mode === "shell") {
          await executeShell();
          return;
        }
        if (parsedQuery.mode === "websearch") {
          await executeWebSearch();
          return;
        }

        // 3. 普通模式无匹配 → 兜底用默认引擎浏览器搜索
        await fallbackToBrowser();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    appWindow,
    currentResults,
    currentEmpty,
    isInResultsMode,
    selectedIndex,
    totalSelectable,
    reset,
    trimmedQuery,
    parsedQuery,
    query,
  ]);

  // 清空历史
  const handleClearHistory = async () => {
    try {
      await clearSearchHistory();
      setPayload((p) =>
        p.kind === "empty" ? { ...p, history: [] } : p,
      );
    } catch (e) {
      console.error("清空历史失败:", e);
    }
  };

  return (
    <div
      className="flex h-full w-full items-start justify-center pt-3"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          hidePanel();
        }
      }}
    >
      {/*
        外层容器（panel）：**完全透明** —— 不再有 box 背景/边框/阴影/圆角
        视觉层次只有一层："搜索框" 本身是一个独立盒子，结果区紧贴下方，底栏流式延伸
        共享布局结构：所有 5 个主题都长这样，只改"搜索框"的视觉样式
      */}
      <div
        className="animate-hud-in flex w-[600px] max-w-[94vw] flex-col"
        style={{
          maxHeight: "min(80vh, 640px)",
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/*
          搜索框本身：**唯一的视觉盒子** —— 承担所有视觉样式（bg + blur + border + shadow + 圆角）
          - 默认态：styleProps.box 提供基础样式
          - focus 态：叠加统一 focus ring（所有主题共享，var(--system-blue) 3px 光晕）
          - hover 态：border 颜色加亮（所有主题共享同一 transition 曲线）

          5 个主题**只**通过 styleProps.box 提供基础调色板，hover/focus 行为统一
        */}
        <div
          ref={searchBoxRef}
          className="group/searchbox flex shrink-0 cursor-text items-center gap-3 px-4 transition-base"
          style={{
            height: 52,
            borderTopLeftRadius: styleProps.box.borderRadius ?? 18,
            borderTopRightRadius: styleProps.box.borderRadius ?? 18,
            borderBottomLeftRadius: styleProps.box.borderRadius ?? 18,
            borderBottomRightRadius: styleProps.box.borderRadius ?? 18,
            // 基础视觉（每个主题自己的 bg/border/shadow/blur）
            backgroundColor: styleProps.box.backgroundColor,
            border: styleProps.box.border,
            boxShadow: styleProps.box.boxShadow,
            backdropFilter: styleProps.box.backdropFilter,
            WebkitBackdropFilter: styleProps.box.WebkitBackdropFilter,
            transitionTimingFunction: "cubic-bezier(0.4, 0, 0.2, 1)",
            transitionDuration: "200ms",
          }}
          onMouseEnter={(e) => {
            // hover：border 颜色变亮（共享 transition）
            e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.22)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = (styleProps.box.border as string) ?? "";
          }}
          onClick={() => inputRef.current?.focus()}
        >
          <span style={styleProps.iconWrap}>
            {styleKind === "sakura" ? (
              <span style={{ fontSize: 14 }}>🌸</span>
            ) : (
              <svg
                viewBox="0 0 16 16"
                className="h-4 w-4 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              >
                <circle cx="7" cy="7" r="4.5" />
                <path d="M10.5 10.5 L14 14" strokeLinecap="round" />
              </svg>
            )}
          </span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => handleInputChange(e.target.value)}
            placeholder="搜索应用、文件、网址…"
            spellCheck={false}
            autoComplete="off"
            onFocus={() => {
              // focus：border 加亮（共享反应，**不动 boxShadow**，避免给 iOS 等纯净风格加光晕）
              // 从 ref 读最新 styleProps，避免闭包捕获旧值（用户聚焦时拖透明度滑块也不会错乱）
              const sp = stylePropsRef.current;
              if (searchBoxRef.current && sp) {
                searchBoxRef.current.style.borderColor = "rgba(255, 255, 255, 0.35)";
                searchBoxRef.current.style.boxShadow =
                  `inset 0 0 0 1px rgba(255, 255, 255, 0.12), ${
                    (sp.box.boxShadow as string) ?? "none"
                  }`;
              }
            }}
            onBlur={() => {
              // blur：还原主题基础样式（同样从 ref 读最新）
              const sp = stylePropsRef.current;
              if (searchBoxRef.current && sp) {
                searchBoxRef.current.style.borderColor =
                  (sp.box.border as string) ?? "";
                searchBoxRef.current.style.boxShadow =
                  (sp.box.boxShadow as string) ?? "none";
              }
            }}
            className="flex-1 border-0 bg-transparent text-base outline-none focus:outline-none focus:ring-0 focus:border-none focus:shadow-none"
            style={{
              outline: "none",
              boxShadow: "none",
              border: "none",
              WebkitTapHighlightColor: "transparent",
              WebkitFocusRingColor: "transparent",
              ...styleProps.input,
            } as React.CSSProperties}
          />
          {/* 选中状态提示（高亮某项时）—— 颜色用主题的 selectionBg/selectionText 保持一致 */}
          {selectedIndex >= 0 && (
            <span
              className="rounded px-1.5 py-0.5 text-2xs"
              style={{
                backgroundColor: styleProps.selectionBg,
                color: styleProps.selectionText,
                fontFamily: "var(--font-mono, monospace)",
              }}
              title="已选中第 N 项，Enter 启动"
            >
              ✓ {selectedIndex + 1}/{totalSelectable}
            </span>
          )}
          {searching && (
            <span
              className="text-xs"
              style={{ color: "rgba(255, 255, 255, 0.4)" }}
            >
              …
            </span>
          )}
        </div>

        {/* 结果区 */}
        <div
          ref={resultsRef}
          className="flex-1 min-h-0 overflow-y-auto"
          style={{ color: styleProps.resultColor }}
        >
          {query.trim() === "" ? (
            <EmptyView
              payload={currentEmpty ?? { recent: [], history: [] }}
              selectedIndex={selectedIndex}
              onSelectIndex={setSelected}
              onClearHistory={handleClearHistory}
              onPickHistory={async (q) => {
                setQuery(q);
                setSelected(-1);
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
              onLaunch={async (item: AppItem) => {
                addSearchHistory(query, item.id).catch(() => {});
                try {
                  await invoke("launch_app", { id: item.id });
                  await hidePanel();
                } catch (err) {
                  console.error(err);
                }
              }}
              selectionBg={styleProps.selectionBg}
              selectionText={styleProps.selectionText}
              resultColor={styleProps.resultColor}
              hintColor={styleProps.hintColor}
              styleKind={styleKind}
            />
          ) : parsedQuery.mode === "shell" ? (
            <ShellPreview
              command={parsedQuery.command}
              shellName={
                settings.general.defaultShell === "powershell"
                  ? "PowerShell"
                  : "命令提示符"
              }
              onRun={executeShell}
            />
          ) : parsedQuery.mode === "websearch" ? (
            // ===== 关键：websearch 模式优先于本地 results =====
            // 之前判断顺序是 payload.kind === "results" 先匹配，
            // 导致用户输入 "g 汗牛充栋" 时虽然 parseQuery 正确解析为 websearch，
            // 但 searchItems 还是返回了"汗牛充栋"这个 app（"g 汗牛充栋" 字符串本身
            // 在 path/category 里命中了）→ UI 显示本地结果 → 用户按 Enter 启动 app，
            // 而不是预期的浏览器搜索。
            //
            // 现在：parseQuery 命中 websearch/shell 时直接走专属预览，
            // 完全不显示本地 results，避免误导用户。
            <WebSearchPreview
              engineName={parsedQuery.engineName}
              query={parsedQuery.query}
              onSearch={executeWebSearch}
            />
          ) : payload.kind === "results" ? (
            <ResultsView
              results={currentResults}
              selectedIndex={selectedIndex}
              onSelect={setSelected}
              onLaunch={async (item: AppItem) => {
                addSearchHistory(query, item.id).catch(() => {});
                try {
                  await invoke("launch_app", { id: item.id });
                  await hidePanel();
                } catch (err) {
                  window.alert(`启动失败：${toMessage(err)}`);
                }
              }}
              selectionBg={styleProps.selectionBg}
              selectionText={styleProps.selectionText}
              resultColor={styleProps.resultColor}
              hintColor={styleProps.hintColor}
              styleKind={styleKind}
            />
          ) : (
            <NoResultsView
              query={trimmedQuery}
              engineName={defaultEngineName(settings)}
              onBrowserSearch={fallbackToBrowser}
            />
          )}
        </div>

        {/* 底部提示 */}
        <div
          className="flex items-center justify-between px-4 py-2 text-2xs"
          style={{
            color: styleProps.hintColor,
            borderTop: styleProps.divider,
          }}
        >
          {parsedQuery.mode === "shell" ? (
            <>
              <span>↵ 用 {settings.general.defaultShell === "powershell" ? "PowerShell" : "命令提示符"} 执行</span>
              <span>Esc 关闭</span>
            </>
          ) : parsedQuery.mode === "websearch" ? (
            <>
              <span>↵ 用 {parsedQuery.engineName} 搜索「{parsedQuery.query}」</span>
              <span>Esc 关闭</span>
            </>
          ) : isInResultsMode ? (
            selectedIndex >= 0 ? (
              <>
                <span>↑↓ 自由选择</span>
                <span>↵ 启动</span>
                <span>Esc 关闭</span>
              </>
            ) : (
              <>
                <span>↑↓ 选中结果</span>
                <span>↵ 用 {defaultEngineName(settings)} 搜索</span>
                <span>Esc 关闭</span>
              </>
            )
          ) : totalSelectable > 0 ? (
            selectedIndex >= 0 ? (
              <>
                <span>↑↓ 自由选择</span>
                <span>↵ 启动</span>
                <span>Esc 关闭</span>
              </>
            ) : (
              <>
                <span>支持拼音/首字母</span>
                <span>↑↓ 浏览最近使用</span>
                <span>Esc 关闭</span>
              </>
            )
          ) : (
            <>
              <span>支持拼音/首字母</span>
              <span>&gt; 空格 进命令行</span>
              <span>Esc 关闭</span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// =============================================================
// 6 种风格样式映射 —— 每个主题自带独立 selectionColor
// 共享布局结构（搜索框是独立圆角盒子 + 结果区紧贴下方 + 底栏流式），
// 共享 hover/focus 动效；只改变：背景色、边框、阴影、blur、选中色
// **全部 6 个主题统一响应 `searchBoxOpacity` / `searchBoxBlur` / `searchBoxBorderRadius` 滑块**
// =============================================================

/**
 * 把 rgba 字符串的 alpha 乘以 `factor`（0.4-1.0）
 * 例：applyOpacity("rgba(255, 0, 0, 0.6)", 0.5) → "rgba(255, 0, 0, 0.3)"
 */
function applyOpacity(rgba: string, factor: number): string {
  const m = rgba.match(/^rgba?\(([^)]+)\)$/);
  if (!m) return rgba;
  const parts = m[1].split(",").map((s) => s.trim());
  if (parts.length < 4) return rgba; // rgb() 没 alpha
  const baseAlpha = parseFloat(parts[3]);
  if (isNaN(baseAlpha)) return rgba;
  const newAlpha = Math.max(0, Math.min(1, baseAlpha * factor));
  return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${newAlpha.toFixed(3)})`;
}

/**
 * 把渐变字符串里所有 rgba() 颜色的 alpha 都乘以 `factor`
 * 例：applyOpacityToGradient("linear-gradient(135deg, rgba(...), rgba(...))", 0.5)
 */
function applyOpacityToGradient(gradient: string, factor: number): string {
  return gradient.replace(
    /rgba?\([^)]+\)/g,
    (m) => applyOpacity(m, factor),
  );
}
function getStyleProps(
  style: SearchBoxStyle,
  a: AppearanceSettings,
): {
  box: React.CSSProperties;
  row?: React.CSSProperties;
  input: React.CSSProperties;
  iconWrap?: React.CSSProperties;
  resultColor: string;
  hintColor: string;
  divider: string;
  /** 选中项背景色 —— 每个主题独立（之前统一用系统蓝，无设计感） */
  selectionBg: string;
  /** 选中项文字色 */
  selectionText: string;
} {
  // 用户透明度滑块 0.4-1.0，所有主题统一用这个乘子
  const op = a.searchBoxOpacity ?? 0.5;
  // 圆角：所有主题都用用户滑块值（aurora/sunset/sakura 大圆角设计通过 boxShadow 体现）
  const radius = a.searchBoxBorderRadius ?? 12;
  // 模糊：所有主题都用用户滑块值（minimal 不强制最低值）
  const blur = a.searchBoxBlur ?? 32;
  switch (style) {
    case "minimal":
      // 极简：纯透明 + 细线，融入桌面。选中：浅灰半透
      return {
        box: {
          backgroundColor: applyOpacity("rgba(0, 0, 0, 0.4)", op),
          border: "1px solid rgba(255, 255, 255, 0.18)",
          borderRadius: radius,
          boxShadow: "none",
          backdropFilter: `blur(${blur}px)`,
          WebkitBackdropFilter: `blur(${blur}px)`,
        },
        input: { color: "rgba(255, 255, 255, 0.92)" },
        iconWrap: { color: "rgba(255, 255, 255, 0.45)" },
        resultColor: "rgba(255, 255, 255, 0.92)",
        hintColor: "rgba(255, 255, 255, 0.4)",
        divider: "1px solid rgba(255, 255, 255, 0.08)",
        selectionBg: "rgba(255, 255, 255, 0.14)",
        selectionText: "rgba(255, 255, 255, 1)",
      };

    case "glass":
      // 玻璃：blur + 半透明白（默认）。选中：系统蓝（Apple 经典）
      return {
        box: {
          backgroundColor: `rgba(20, 20, 22, ${op.toFixed(3)})`,
          border: "1px solid rgba(255, 255, 255, 0.12)",
          borderRadius: radius,
          boxShadow: `0 8px 32px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255,255,255,0.04) inset`,
          backdropFilter: `blur(${blur}px) saturate(180%)`,
          WebkitBackdropFilter: `blur(${blur}px) saturate(180%)`,
        },
        input: { color: "rgba(255, 255, 255, 0.95)" },
        iconWrap: { color: "rgba(255, 255, 255, 0.5)" },
        resultColor: "rgba(255, 255, 255, 0.95)",
        hintColor: "rgba(255, 255, 255, 0.4)",
        divider: "1px solid rgba(255, 255, 255, 0.08)",
        selectionBg: "rgba(0, 122, 255, 0.85)",
        selectionText: "rgba(255, 255, 255, 1)",
      };

    case "ios":
      // iOS 毛玻璃：参考 iOS 16+ 系统材质，**无任何彩色光晕**。选中：纯白半透（Apple 标准）
      return {
        box: {
          backgroundColor: `rgba(28, 28, 30, ${op.toFixed(3)})`,
          border: "1px solid rgba(255, 255, 255, 0.08)",
          borderRadius: radius,
          boxShadow:
            "0 8px 32px rgba(0, 0, 0, 0.28), inset 0 0 0 0.5px rgba(255, 255, 255, 0.08)",
          backdropFilter: `blur(${Math.max(blur, 20)}px) saturate(180%)`,
          WebkitBackdropFilter: `blur(${Math.max(blur, 20)}px) saturate(180%)`,
        },
        input: { color: "rgba(255, 255, 255, 0.96)" },
        iconWrap: { color: "rgba(255, 255, 255, 0.55)" },
        resultColor: "rgba(255, 255, 255, 0.96)",
        hintColor: "rgba(255, 255, 255, 0.4)",
        divider: "1px solid rgba(255, 255, 255, 0.06)",
        // iOS 用纯白半透明作为选中（系统默认），不抢眼
        selectionBg: "rgba(255, 255, 255, 0.22)",
        selectionText: "rgba(255, 255, 255, 1)",
      };

    case "aurora":
      // 极光：深蓝紫渐变 + 蓝绿光晕边框。选中：青蓝绿（teal/cyan）
      // 渐变里的每个 rgba alpha 都乘以 op，保证滑块实时响应
      const auroraBg = applyOpacityToGradient(
        "linear-gradient(135deg, rgba(35, 20, 80, 0.75) 0%, rgba(10, 40, 80, 0.7) 45%, rgba(15, 80, 90, 0.6) 100%)",
        op,
      );
      return {
        box: {
          backgroundColor: applyOpacity("rgba(20, 16, 48, 0.85)", op),
          backgroundImage: auroraBg,
          border: "1px solid rgba(120, 220, 200, 0.35)",
          borderRadius: radius,
          boxShadow:
            // 极光的关键：双层光晕（蓝紫 + 蓝绿），柔和不刺眼
            "0 0 50px rgba(80, 200, 220, 0.18), 0 0 80px rgba(120, 80, 220, 0.14), 0 12px 40px rgba(0, 0, 0, 0.45), inset 0 0 0 1px rgba(160, 240, 220, 0.1)",
          backdropFilter: `blur(${blur}px) saturate(180%)`,
          WebkitBackdropFilter: `blur(${blur}px) saturate(180%)`,
        },
        input: { color: "rgba(235, 250, 255, 0.96)" },
        iconWrap: { color: "rgba(140, 230, 220, 0.85)" },
        resultColor: "rgba(235, 250, 255, 0.95)",
        hintColor: "rgba(160, 220, 220, 0.5)",
        divider: "1px solid rgba(120, 220, 200, 0.14)",
        // 选中：青蓝绿（teal）半透 + 微弱光晕
        selectionBg: "rgba(80, 200, 200, 0.28)",
        selectionText: "rgba(220, 255, 250, 1)",
      };

    case "sunset":
      // 日落：暖紫粉渐变 + 金边。选中：金橙（amber）
      const sunsetBg = applyOpacityToGradient(
        "linear-gradient(135deg, rgba(80, 30, 70, 0.75) 0%, rgba(180, 80, 90, 0.6) 50%, rgba(255, 160, 100, 0.55) 100%)",
        op,
      );
      return {
        box: {
          backgroundColor: applyOpacity("rgba(60, 30, 50, 0.78)", op),
          backgroundImage: sunsetBg,
          border: "1px solid rgba(255, 200, 120, 0.45)",
          borderRadius: radius,
          boxShadow:
            // 暖色光晕：橙粉 + 金黄
            "0 0 50px rgba(255, 160, 100, 0.18), 0 0 80px rgba(220, 100, 130, 0.16), 0 12px 40px rgba(0, 0, 0, 0.4), inset 0 0 0 1px rgba(255, 220, 150, 0.12)",
          backdropFilter: `blur(${blur}px) saturate(180%)`,
          WebkitBackdropFilter: `blur(${blur}px) saturate(180%)`,
        },
        input: { color: "rgba(255, 248, 235, 0.97)" },
        iconWrap: { color: "rgba(255, 210, 140, 0.9)" },
        resultColor: "rgba(255, 248, 235, 0.96)",
        hintColor: "rgba(255, 200, 160, 0.55)",
        divider: "1px solid rgba(255, 200, 120, 0.15)",
        // 选中：金橙（amber）半透
        selectionBg: "rgba(255, 175, 80, 0.32)",
        selectionText: "rgba(255, 245, 220, 1)",
      };

    case "sakura":
      // 樱花：浅粉白 + 粉边。选中：粉红玫红。**唯一浅色主题**，适合浅色桌面
      const sakuraBg = applyOpacityToGradient(
        "linear-gradient(135deg, rgba(255, 240, 245, 0.82) 0%, rgba(252, 230, 240, 0.75) 50%, rgba(248, 220, 235, 0.7) 100%)",
        op,
      );
      return {
        box: {
          backgroundColor: applyOpacity("rgba(255, 245, 250, 0.78)", op),
          backgroundImage: sakuraBg,
          border: "1px solid rgba(255, 150, 190, 0.5)",
          borderRadius: radius,
          boxShadow:
            "0 8px 32px rgba(220, 120, 160, 0.22), 0 0 60px rgba(255, 180, 210, 0.18), inset 0 0 0 1px rgba(255, 255, 255, 0.5)",
          backdropFilter: `blur(${blur}px) saturate(160%)`,
          WebkitBackdropFilter: `blur(${blur}px) saturate(160%)`,
        },
        input: { color: "rgba(80, 30, 50, 0.95)" },
        iconWrap: { color: "rgba(220, 80, 130, 0.9)" },
        resultColor: "rgba(80, 30, 50, 0.95)",
        hintColor: "rgba(160, 80, 110, 0.55)",
        divider: "1px solid rgba(255, 150, 190, 0.22)",
        // 选中：粉红玫红
        selectionBg: "rgba(255, 120, 170, 0.32)",
        selectionText: "rgba(80, 20, 50, 1)",
      };

    default:
      return getStyleProps("glass", a);
  }
}

// =============================================================
// Query 模式解析（保持与原实现一致）
// =============================================================
type ParsedQuery =
  | { mode: "normal" }
  | { mode: "shell"; command: string }
  | { mode: "websearch"; engineKey: string; engineName: string; query: string };

function parseQuery(
  raw: string,
  settings: {
    general: { searchMode: string };
    searchEngines: { key: string; name: string }[];
  },
): ParsedQuery {
  const q = raw.trim();
  if (!q) return { mode: "normal" };

  // 命令行模式：> 开头的整条命令（必须 > 后有空格或直接接命令字符）
  if (q.startsWith(">")) {
    return {
      mode: "shell",
      command: q.slice(1).replace(/^\s+/, ""),
    };
  }

  // 引擎搜索模式：<key> <query> 或 <keyword> <query>
  // 取第一个 token
  const firstSpace = q.indexOf(" ");
  if (firstSpace > 0) {
    const head = q.slice(0, firstSpace).toLowerCase();
    const rest = q.slice(firstSpace + 1);
    const engine = settings.searchEngines.find(
      (e) => e.key.toLowerCase() === head || e.name.toLowerCase() === head,
    );
    if (engine) {
      return {
        mode: "websearch",
        engineKey: engine.key,
        engineName: engine.name,
        query: rest,
      };
    }
  }

  return { mode: "normal" };
}

/**
 * 获取用户在「设置 → 搜索」里配置的默认搜索引擎的**显示名**
 *
 * 关键：必须读 `settings.general.default_search_engine_key`，
 * 而不是 `settings.searchEngines[0]?.key`。
 *
 * 原因：
 * - searchEngines[0] 是列表里第一个引擎（受用户编辑顺序影响）
 * - default_search_engine_key 才是用户在设置里选的默认引擎
 * - 之前取 searchEngines[0] 会出现"设置里选 Baidu、UI 显示 Google"的不一致
 *
 * 找不到时（用户配置的 key 已被删除）→ 兜底用列表第一个，都没有就回退 "Baidu"
 */
function defaultEngineName(settings: {
  general: { defaultSearchEngineKey: string };
  searchEngines: { key: string; name: string }[];
}): string {
  const configuredKey = settings.general.defaultSearchEngineKey;
  const configured = settings.searchEngines.find(
    (e) => e.key === configuredKey,
  );
  if (configured) return configured.name;

  // 用户配置的 key 在列表里找不到（被删了？）→ 兜底用列表第一个
  if (settings.searchEngines.length > 0) {
    return settings.searchEngines[0].name;
  }
  return "Baidu";
}

/** 无结果视图：显示提示 + "按 Enter 用百度搜索" */
function NoResultsView({
  query,
  engineName,
  onBrowserSearch,
}: {
  query: string;
  engineName: string;
  onBrowserSearch: () => void;
}) {
  return (
    <div
      className="flex flex-col items-center gap-2 px-4 py-6 text-center"
      style={{ color: "rgba(255, 255, 255, 0.6)" }}
    >
      <div className="text-sm">未找到「{query}」相关的应用</div>
      <button
        type="button"
        onClick={onBrowserSearch}
        className="mt-1 flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs transition-hover"
        style={{
          backgroundColor: "rgba(255, 255, 255, 0.08)",
          color: "rgba(255, 255, 255, 0.85)",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.14)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.08)";
        }}
      >
        <svg
          viewBox="0 0 16 16"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <path d="M5 3h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
          <path d="M3 7h10" />
        </svg>
        <span>按 Enter 用 {engineName} 搜索</span>
      </button>
    </div>
  );
}

// =============================================================
// 子组件：命令行模式预览
// =============================================================
function ShellPreview({
  command,
  shellName,
  onRun,
}: {
  command: string;
  shellName: string;
  onRun: () => void;
}) {
  return (
    <div
      className="flex flex-col items-center gap-2 px-4 py-5 text-center"
      style={{ color: "rgba(255, 255, 255, 0.6)" }}
    >
      <div
        className="flex items-center gap-2 text-xs"
        style={{ color: "rgba(255, 255, 255, 0.4)" }}
      >
        <svg
          viewBox="0 0 16 16"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <path d="M2 4l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M6 12h8" strokeLinecap="round" />
        </svg>
        <span>命令行模式（{shellName}）</span>
      </div>
      <div
        className="w-full max-w-md rounded-md px-3 py-2 font-mono text-sm"
        style={{
          backgroundColor: "rgba(0, 0, 0, 0.4)",
          color: "rgba(0, 255, 128, 0.95)",
        }}
      >
        {command}
      </div>
      <button
        type="button"
        onClick={onRun}
        className="mt-1 flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs transition-hover"
        style={{
          backgroundColor: "rgba(255, 255, 255, 0.08)",
          color: "rgba(255, 255, 255, 0.85)",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.14)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.08)";
        }}
      >
        <span>按 Enter 执行（{shellName}）</span>
      </button>
    </div>
  );
}

// =============================================================
// 子组件：网络搜索模式预览
// =============================================================
function WebSearchPreview({
  engineName,
  query,
  onSearch,
}: {
  engineName: string;
  query: string;
  onSearch: () => void;
}) {
  return (
    <div
      className="flex flex-col items-center gap-2 px-4 py-5 text-center"
      style={{ color: "rgba(255, 255, 255, 0.6)" }}
    >
      <div
        className="flex items-center gap-2 text-xs"
        style={{ color: "rgba(255, 255, 255, 0.4)" }}
      >
        <svg
          viewBox="0 0 16 16"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
        >
          <circle cx="7" cy="7" r="4.5" />
          <path d="M10.5 10.5 L14 14" strokeLinecap="round" />
        </svg>
        <span>网络搜索（{engineName}）</span>
      </div>
      <div
        className="w-full max-w-md truncate rounded-md px-3 py-2 text-sm"
        style={{
          backgroundColor: "rgba(0, 0, 0, 0.4)",
          color: "rgba(255, 255, 255, 0.9)",
        }}
      >
        {query}
      </div>
      <button
        type="button"
        onClick={onSearch}
        className="mt-1 flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs transition-hover"
        style={{
          backgroundColor: "rgba(255, 255, 255, 0.08)",
          color: "rgba(255, 255, 255, 0.85)",
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.14)";
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.backgroundColor = "rgba(255, 255, 255, 0.08)";
        }}
      >
        <span>按 Enter 用 {engineName} 搜索</span>
      </button>
    </div>
  );
}

// =============================================================
// 子组件：结果列表
// =============================================================
function ResultsView({
  results,
  selectedIndex,
  onSelect,
  onLaunch,
  selectionBg,
  selectionText,
  resultColor,
  hintColor,
  styleKind,
}: {
  results: SearchHit[];
  selectedIndex: number;
  onSelect: (i: number) => void;
  onLaunch: (item: AppItem) => void;
  selectionBg: string;
  selectionText: string;
  /** 非选中文字色 —— sakura 主题是深色，其他是白色 */
  resultColor: string;
  /** 副文字色（subtitle/hint） */
  hintColor: string;
  styleKind: SearchBoxStyle;
}) {
  if (results.length === 0) {
    return (
      <div
        className="px-4 py-6 text-center text-sm"
        style={{ color: "rgba(255, 255, 255, 0.5)" }}
      >
        未找到匹配项
      </div>
    );
  }
  return (
    <>
      {results.map((r, i) => (
        <ResultRow
          key={r.item.id}
          rank={i + 1}
          item={r.item}
          subtitle={`${r.matchField} · 匹配度 ${r.score}`}
          selected={i === selectedIndex}
          rowIndex={i}
          onSelect={() => onSelect(i)}
          onLaunch={() => onLaunch(r.item)}
          selectionBg={selectionBg}
          selectionText={selectionText}
          resultColor={resultColor}
          hintColor={hintColor}
          styleKind={styleKind}
        />
      ))}
    </>
  );
}

// =============================================================
// 子组件：空查询视图（最近 + 历史）
//
// 关键设计：selectedIndex 是**扁平**的，跨过分组
//   - 0 .. recent.length-1   → 对应"最近使用"分组
//   - recent.length .. N-1   → 对应"搜索历史"分组
// 用户按 ↑/↓ 时 selectedIndex 自由 +1/-1，无需切换"焦点区域"
// 索引 -1 表示"焦点在输入框，无选中"
// =============================================================
function EmptyView({
  payload,
  selectedIndex,
  onClearHistory,
  onPickHistory,
  onSelectIndex,
  onLaunch,
  selectionBg,
  selectionText,
  resultColor,
  hintColor,
  styleKind,
}: {
  payload: SearchEmptyPayload;
  /** 扁平选中索引，-1 = 无选中（焦点在输入框） */
  selectedIndex: number;
  onClearHistory: () => void;
  onPickHistory: (q: string) => void;
  /** 鼠标 hover 时同步高亮（让用户用鼠标也能用 ↑/↓ 续上） */
  onSelectIndex: (i: number) => void;
  onLaunch: (item: AppItem) => void;
  selectionBg: string;
  selectionText: string;
  resultColor: string;
  hintColor: string;
  styleKind: SearchBoxStyle;
}) {
  const hasRecent = payload.recent.length > 0;
  const hasHistory = payload.history.length > 0;
  if (!hasRecent && !hasHistory) {
    return (
      <div
        className="px-4 py-8 text-center text-sm"
        style={{ color: "rgba(255, 255, 255, 0.5)" }}
      >
        输入关键字开始搜索，或按 ↑↓ 浏览最近使用
      </div>
    );
  }
  // recent 从 0 开始，history 从 recent.length 开始
  const recentOffset = 0;
  const historyOffset = payload.recent.length;
  return (
    <>
      {hasRecent && (
        <Section title="最近使用">
          {payload.recent.map((r, i) => {
            const flatIndex = recentOffset + i;
            return (
              <ResultRow
                key={r.item.id}
                rank={i + 1}
                item={r.item}
                subtitle={
                  r.lastUsedAt
                    ? `上次使用：${formatRelativeTime(r.lastUsedAt)}`
                    : undefined
                }
                selected={flatIndex === selectedIndex}
                rowIndex={flatIndex}
                onSelect={() => onSelectIndex(flatIndex)}
                onLaunch={() => onLaunch(r.item)}
                selectionBg={selectionBg}
                selectionText={selectionText}
                resultColor={resultColor}
                hintColor={hintColor}
                styleKind={styleKind}
              />
            );
          })}
        </Section>
      )}
      {hasHistory && (
        <Section
          title="搜索历史"
          rightAction={
            <button
              type="button"
              onClick={onClearHistory}
              className="text-2xs transition-hover hover:opacity-80"
              style={{ color: "rgba(255, 255, 255, 0.4)" }}
            >
              清空
            </button>
          }
        >
          {payload.history.map((h, j) => {
            const flatIndex = historyOffset + j;
            return (
              <HistoryRow
                key={h.id}
                query={h.query}
                timestamp={h.timestamp}
                selected={flatIndex === selectedIndex}
                rowIndex={flatIndex}
                onSelect={() => onSelectIndex(flatIndex)}
                onClick={() => onPickHistory(h.query)}
                selectionBg={selectionBg}
                selectionText={selectionText}
                resultColor={resultColor}
                hintColor={hintColor}
              />
            );
          })}
        </Section>
      )}
    </>
  );
}

function Section({
  title,
  rightAction,
  children,
}: {
  title: string;
  rightAction?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div
        className="flex items-center justify-between px-4 pt-3 pb-1.5 text-2xs font-semibold uppercase tracking-wider"
        style={{
          color: "rgba(255, 255, 255, 0.45)",
        }}
      >
        <span>{title}</span>
        {rightAction}
      </div>
      {children}
    </div>
  );
}

function ResultRow({
  rank,
  item,
  subtitle,
  selected,
  rowIndex,
  onSelect,
  onLaunch,
  selectionBg,
  selectionText,
  resultColor,
  hintColor,
  styleKind,
}: {
  rank: number;
  item: AppItem;
  subtitle?: string;
  selected: boolean;
  /** 扁平索引，用于键盘导航时 scrollIntoView */
  rowIndex: number;
  onSelect: () => void;
  onLaunch: () => void;
  selectionBg: string;
  selectionText: string;
  /** 非选中文字色（sakura 主题是深色，其他是白色） */
  resultColor: string;
  /** 副文字色 */
  hintColor: string;
  /** 主题类型 —— 浅色主题下图片背景需要淡灰，深色主题下保持半透白 */
  styleKind: SearchBoxStyle;
}) {
  return (
    <button
      type="button"
      data-row-index={rowIndex}
      onClick={onLaunch}
      onMouseEnter={onSelect}
      className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition-hover"
      style={{
        backgroundColor: selected ? selectionBg : "transparent",
        // selectionText 是选中态文字色；sakura 主题是深色，glass/ios 等是白色
        color: selected ? selectionText : resultColor,
      }}
    >
      <span
        className="w-5 shrink-0 text-2xs tabular-nums"
        style={{
          color: selected ? selectionText : resultColor,
          opacity: selected ? 0.6 : 0.3,
        }}
      >
        {rank}
      </span>
      <div
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-xs overflow-hidden"
        style={{
          // 浅色主题（sakura）下图片背景需要淡灰；深色主题下保持半透白
          backgroundColor:
            styleKind === "sakura"
              ? "rgba(0, 0, 0, 0.05)"
              : "rgba(255, 255, 255, 0.1)",
        }}
      >
        <img
          src={getItemIcon(item)}
          alt=""
          className="h-full w-full object-contain"
          draggable={false}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{item.name}</div>
        {subtitle && (
          <div
            className="truncate text-2xs"
            style={{
              color: selected ? selectionText : hintColor,
              opacity: selected ? 0.75 : 1,
            }}
          >
            {subtitle}
          </div>
        )}
      </div>
    </button>
  );
}

function HistoryRow({
  query,
  timestamp,
  selected,
  rowIndex,
  onSelect,
  onClick,
  selectionBg,
  selectionText,
  resultColor,
  hintColor,
}: {
  query: string;
  timestamp: string;
  selected: boolean;
  /** 扁平索引，用于键盘导航时 scrollIntoView */
  rowIndex: number;
  onSelect: () => void;
  onClick: () => void;
  selectionBg: string;
  selectionText: string;
  resultColor: string;
  hintColor: string;
}) {
  return (
    <button
      type="button"
      data-row-index={rowIndex}
      onClick={onClick}
      onMouseEnter={onSelect}
      className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition-hover"
      style={{
        backgroundColor: selected ? selectionBg : "transparent",
        color: selected ? selectionText : resultColor,
      }}
    >
      <svg
        viewBox="0 0 16 16"
        className="h-3.5 w-3.5 shrink-0"
        fill="none"
        stroke={selected ? selectionText : hintColor}
        strokeWidth="1.4"
      >
        <circle cx="8" cy="8" r="6" />
        <path d="M8 5 V8 L10 9.5" strokeLinecap="round" />
      </svg>
      <span
        className="flex-1 truncate"
        style={{
          color: selected ? selectionText : resultColor,
        }}
      >
        {query}
      </span>
      <span
        className="text-2xs"
        style={{
          color: selected ? selectionText : hintColor,
          opacity: selected ? 0.7 : 1,
        }}
      >
        {formatRelativeTime(timestamp)}
      </span>
    </button>
  );
}

function formatRelativeTime(rfc3339: string): string {
  try {
    const t = new Date(rfc3339).getTime();
    const now = Date.now();
    const diff = now - t;
    if (diff < 0) return "刚刚";
    const min = Math.floor(diff / 60_000);
    if (min < 1) return "刚刚";
    if (min < 60) return `${min} 分钟前`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr} 小时前`;
    const day = Math.floor(hr / 24);
    if (day < 30) return `${day} 天前`;
    return new Date(rfc3339).toLocaleDateString();
  } catch {
    return "";
  }
}

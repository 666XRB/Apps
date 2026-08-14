/**
 * AppearanceSettings - 外观设置
 *
 * - 主题（已在通用设置中提供）
 * - 图标大小
 * - 视图模式（网格 / 列表）
 * - 侧边栏宽度
 * - 显示底部状态栏
 * - 启用动画
 * - 主窗口圆角 / 透明度
 * - 搜索框 5 种风格（带实时预览） + 圆角 / 透明度 / 模糊
 */
import { useEffect, useRef, useState } from "react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { Section, Row, Toggle, NumberInput } from "./ui";
import type {
  IconSize,
  ViewMode,
  SearchBoxStyle,
  AppearanceSettings as AppearanceSettingsType,
} from "../../types/settings";
import { SearchBoxStylePreview } from "./SearchBoxStylePreview";

interface StyleMeta {
  key: SearchBoxStyle;
  name: string;
  tagline: string;
  description: string;
}

const STYLE_META: StyleMeta[] = [
  {
    key: "minimal",
    name: "极简",
    tagline: "轻如鸿毛",
    description: "纯透明背景 + 细线描边，融入桌面不抢戏",
  },
  {
    key: "glass",
    name: "玻璃",
    tagline: "Spotlight 经典",
    description: "macOS Spotlight 同款半透明白，蓝色选中",
  },
  {
    key: "ios",
    name: "iOS",
    tagline: "纯净毛玻璃",
    description: "iOS 系统材质：纯净模糊 + 极淡投影，完全无光晕",
  },
  {
    key: "aurora",
    name: "极光",
    tagline: "深邃夜光",
    description: "深蓝紫渐变 + 蓝绿光晕边框 + 青蓝绿选中",
  },
  {
    key: "sunset",
    name: "日落",
    tagline: "暖意盎然",
    description: "暖紫粉渐变 + 金边 + 金橙选中，温暖不刺眼",
  },
  {
    key: "sakura",
    name: "樱花",
    tagline: "浅色清新",
    description: "浅粉白 + 粉边 + 粉红玫红选中，适合浅色桌面",
  },
];

export function AppearanceSettings() {
  const { settings, update, isLoading, error } = useSettingsStore();
  const a = settings.appearance;
  // 保存状态指示（实时反馈给用户："我的修改到底有没有被存进去？"）
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  );
  const [saveMsg, setSaveMsg] = useState<string>("");

  // 包装 update，自动显示保存状态
  const updateWithStatus = async (partial: Parameters<typeof update>[0]) => {
    setSaveState("saving");
    setSaveMsg("正在保存…");
    try {
      await update(partial);
      setSaveState("saved");
      setSaveMsg("已保存 ✓（重启后保持）");
      // 2 秒后回到 idle
      setTimeout(() => {
        setSaveState((s) => (s === "saved" ? "idle" : s));
        setSaveMsg("");
      }, 2000);
    } catch (e) {
      setSaveState("error");
      setSaveMsg("保存失败：" + (e instanceof Error ? e.message : String(e)));
    }
  };

  /** 重置外观到默认值（解决"看起来一直是默认值/状态错乱"的兜底） */
  const resetAppearance = async () => {
    if (
      !window.confirm(
        "确定要把外观设置全部重置为默认值吗？\n\n会重置：主题、圆角、透明度、模糊、风格等。\n其他设置（数据/快捷键/通用）不受影响。",
      )
    )
      return;
    // 直接 import 一次避免循环依赖
    const { DEFAULT_SETTINGS } = await import("../../types/settings");
    await updateWithStatus({ appearance: { ...DEFAULT_SETTINGS.appearance } });
  };

  return (
    <div className="flex flex-col gap-6">
      {/* 保存状态条（顶部常驻） */}
      <div
        className="flex items-center justify-between rounded-md px-3 py-1.5 text-xs"
        style={{
          backgroundColor:
            saveState === "error"
              ? "var(--destructive, rgba(255, 0, 0, 0.1))"
              : saveState === "saved"
                ? "var(--success, rgba(0, 200, 100, 0.1))"
                : "var(--bg-tertiary)",
          color:
            saveState === "error"
              ? "var(--destructive, #d70015)"
              : saveState === "saved"
                ? "var(--success, #34c759)"
                : "var(--text-tertiary)",
        }}
      >
        <span>
          {saveState === "saving" && "⏳ 正在保存到数据库…"}
          {saveState === "saved" && `✓ ${saveMsg}`}
          {saveState === "error" && `✗ ${saveMsg}`}
          {saveState === "idle" &&
            (isLoading
              ? "正在加载设置…"
              : error
                ? `加载失败：${error}`
                : "外观设置实时保存，重启后保持")}
        </span>
        <button
          type="button"
          onClick={resetAppearance}
          className="rounded px-2 py-0.5 text-2xs"
          style={{
            backgroundColor: "var(--bg-primary)",
            color: "var(--text-primary)",
            border: "1px solid var(--border-subtle)",
          }}
        >
          重置外观
        </button>
      </div>

      <Section title="图标">
        <Row label="图标大小">
          <div className="flex gap-1 rounded-md p-0.5" style={{ backgroundColor: "var(--bg-tertiary)" }}>
            {(["large", "medium", "small"] as IconSize[]).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => updateWithStatus({ appearance: { ...a, iconSize: sz } })}
                className="rounded px-3 py-1 text-xs"
                style={{
                  backgroundColor:
                    a.iconSize === sz ? "var(--bg-primary)" : "transparent",
                  color: "var(--text-primary)",
                  boxShadow:
                    a.iconSize === sz ? "var(--shadow-sm)" : "none",
                }}
              >
                {sz === "large" ? "大" : sz === "medium" ? "中" : "小"}
              </button>
            ))}
          </div>
        </Row>
      </Section>

      <Section title="布局">
        <Row label="默认视图模式">
          <div className="flex gap-1 rounded-md p-0.5" style={{ backgroundColor: "var(--bg-tertiary)" }}>
            {(["grid", "list"] as ViewMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => updateWithStatus({ appearance: { ...a, viewMode: m } })}
                className="rounded px-3 py-1 text-xs"
                style={{
                  backgroundColor:
                    a.viewMode === m ? "var(--bg-primary)" : "transparent",
                  color: "var(--text-primary)",
                  boxShadow:
                    a.viewMode === m ? "var(--shadow-sm)" : "none",
                }}
              >
                {m === "grid" ? "网格" : "列表"}
              </button>
            ))}
          </div>
        </Row>
        <Row label="侧边栏宽度（像素）">
          <NumberInput
            value={a.sidebarWidth}
            min={160}
            max={360}
            step={10}
            onChange={(v) => updateWithStatus({ appearance: { ...a, sidebarWidth: v } })}
          />
        </Row>
        <Row label="显示底部状态栏">
          <Toggle
            checked={a.showInspectorBar}
            onChange={(v) =>
              updateWithStatus({ appearance: { ...a, showInspectorBar: v } })
            }
          />
        </Row>
      </Section>

      <Section title="主窗口外观">
        <SliderRow
          label="圆角半径"
          hint="0~24px，0 为方形（需要 transparent 窗口）"
          value={a.windowBorderRadius}
          min={0}
          max={24}
          unit="px"
          cssVar="--window-border-radius"
          onCommit={(v) =>
            updateWithStatus({ appearance: { ...a, windowBorderRadius: v } })
          }
        />
        <SliderRow
          label="背景透明度"
          hint="0.4~1.0，数值越小越能透到桌面"
          value={Math.round(a.windowOpacity * 100)}
          min={40}
          max={100}
          unit="%"
          cssVar="--window-opacity"
          onCommit={(v) =>
            updateWithStatus({ appearance: { ...a, windowOpacity: v / 100 } })
          }
        />
      </Section>

      <Section title="搜索框外观">
        {/* 风格选择 + 实时预览 */}
        <div className="px-3 py-2">
          <div
            className="mb-2 flex items-center justify-between"
            style={{ color: "var(--text-primary)" }}
          >
            <span className="text-sm">风格</span>
            <span
              className="text-2xs"
              style={{ color: "var(--text-tertiary, rgba(0,0,0,0.45))" }}
            >
              {STYLE_META.find((m) => m.key === a.searchBoxStyle)?.tagline}
            </span>
          </div>
          {/* 5 个并排预览卡片 */}
          <div className="grid grid-cols-5 gap-2">
            {STYLE_META.map((m) => (
              <StyleCard
                key={m.key}
                meta={m}
                active={a.searchBoxStyle === m.key}
                appearance={a}
                onClick={() =>
                  updateWithStatus({ appearance: { ...a, searchBoxStyle: m.key } })
                }
              />
            ))}
          </div>
          <p
            className="mt-2 text-2xs leading-relaxed"
            style={{ color: "var(--text-tertiary, rgba(0,0,0,0.45))" }}
          >
            {STYLE_META.find((m) => m.key === a.searchBoxStyle)?.description}
          </p>
        </div>

        <SliderRow
          label="圆角半径"
          hint="0~24px，0 为方形（聚光风格强制 18+）"
          value={a.searchBoxBorderRadius}
          min={0}
          max={24}
          unit="px"
          cssVar="--search-box-border-radius"
          onCommit={(v) =>
            updateWithStatus({ appearance: { ...a, searchBoxBorderRadius: v } })
          }
        />
        <SliderRow
          label="背景透明度"
          hint="0.4~1.0，数值越小越能透到桌面（极简/终端风格会忽略）"
          value={Math.round(a.searchBoxOpacity * 100)}
          min={40}
          max={100}
          unit="%"
          cssVar="--search-box-opacity"
          onCommit={(v) =>
            updateWithStatus({ appearance: { ...a, searchBoxOpacity: v / 100 } })
          }
        />
        <SliderRow
          label="背景模糊"
          hint="0~40px，0 表示不模糊（更省 GPU）"
          value={a.searchBoxBlur}
          min={0}
          max={40}
          unit="px"
          cssVar="--search-box-blur"
          onCommit={(v) => updateWithStatus({ appearance: { ...a, searchBoxBlur: v } })}
        />
      </Section>

      <Section title="动效">
        <Row
          label="启用动画"
          description="关闭后所有过渡动画立即完成（提升性能）"
        >
          <Toggle
            checked={a.animationEnabled}
            onChange={(v) =>
              updateWithStatus({ appearance: { ...a, animationEnabled: v } })
            }
          />
        </Row>
      </Section>
    </div>
  );
}

// =============================================================
// 滑块行（性能优化：拖动时只更新 CSS 变量，松开时才持久化 settings）
// =============================================================
function SliderRow({
  label,
  hint,
  value,
  min,
  max,
  unit,
  cssVar, // 拖动时实时更新到哪个 CSS 变量
  onCommit,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  cssVar: string;
  onCommit: (v: number) => void;
}) {
  // 本地草稿：拖动时不触发 onChange（避免每帧写 DB / 触发 React 全树 re-render）
  const [draft, setDraft] = useState(value);

  // 受控同步：当外部 value 变化时（比如从 DB 加载完成），同步本地草稿
  useEffect(() => {
    setDraft(value);
  }, [value]);

  // 用 ref 跟踪"是否正在拖动"（避免 useState 触发 re-render）
  const armedRef = useRef(false);
  // 用 ref 保存"最新的 onCommit 和 draft"，避免 useEffect 频繁重装监听器
  // （父组件每次 render 都会创建新的 onCommit 函数，导致 listener 被拆了重装）
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const draftRef = useRef(draft);
  draftRef.current = draft;

  /** 拖动期间：只更新本地草稿 + 实时写 CSS 变量（视觉实时），不写 settings */
  const handleChange = (v: number) => {
    setDraft(v);
    // ===== 关键修复：立即同步 ref =====
    // 之前 `draftRef.current = draft;` 只在每次 render 时同步（useEffect 触发）
    // 但 React 19 之前 setState 是异步的，pointerup 触发时 render 还没跑
    // → draftRef.current 还是旧值 → "设了 100 实际存了 78"
    // 现在 setDraft 后立刻同步 ref，pointerup 触发时拿到的就是最新值
    draftRef.current = v;
    // 实时更新 CSS 变量 → 拖动时立即看到效果
    if (unit === "px") {
      document.documentElement.style.setProperty(cssVar, `${v}px`);
    } else if (unit === "%") {
      // 透明度用 % 显示，但 CSS 变量期望 0~1
      document.documentElement.style.setProperty(cssVar, String(v / 100));
    } else {
      document.documentElement.style.setProperty(cssVar, String(v));
    }
  };

  /**
   * 关键修复：必须监听 document 上的 pointerup/pointercancel，
   * 否则用户拖到滑块外松开时（极其常见的操作！），input 元素上的
   * onMouseUp 不会触发，onCommit 永远不被调用 → 拖动白费
   *
   * 通过 ref 拿最新值，effect 只挂载一次（deps=[]），彻底消除重装窗口
   */
  useEffect(() => {
    const tryCommit = () => {
      if (!armedRef.current) return;
      armedRef.current = false;
      onCommitRef.current(draftRef.current);
      document.body.style.userSelect = "";
    };
    const onBlur = () => tryCommit();
    // 用 pointerup 一次性覆盖鼠标和触摸
    document.addEventListener("pointerup", tryCommit, true);
    document.addEventListener("pointercancel", tryCommit, true);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("pointerup", tryCommit, true);
      document.removeEventListener("pointercancel", tryCommit, true);
      window.removeEventListener("blur", onBlur);
      document.body.style.userSelect = "";
    };
  }, []);

  const handlePointerDown = () => {
    armedRef.current = true;
    // 防止拖动时选中文字
    document.body.style.userSelect = "none";
  };

  return (
    <div className="flex flex-col gap-1 px-3 py-2">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-sm" style={{ color: "var(--text-primary)" }}>
            {label}
          </div>
          {hint && (
            <div
              className="mt-0.5 text-2xs"
              style={{ color: "var(--text-tertiary, rgba(0,0,0,0.45))" }}
            >
              {hint}
            </div>
          )}
        </div>
        <div
          className="rounded px-2 py-0.5 font-mono text-xs"
          style={{
            backgroundColor: "var(--bg-tertiary)",
            color: "var(--text-secondary)",
            minWidth: "56px",
            textAlign: "center",
          }}
        >
          {draft} {unit}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={draft}
        onChange={(e) => handleChange(Number(e.target.value))}
        onPointerDown={handlePointerDown}
        // ===== 关键修复：键盘改滑块时也能 commit =====
        // 之前只有 pointerdown 会把 armedRef 置 true，键盘改滑块不触发 pointerdown
        // → 用户用方向键调后不会 commit → 设置不持久
        // onInputChange（change 事件）触发时机：input 失去焦点 或 Enter 键 或 value 变化完成
        // 在这里手动把 armedRef 置 true，让 tryCommit 能正确触发
        onInput={() => {
          // React 的 onChange 实际就是 input 事件
          // 如果是键盘触发的（pointerdown 没触发），armedRef 还是 false
          // 这里强制设 true，让下一次 pointerup/blur 能 commit
          // （pointerup 不会因键盘触发，但 blur 会：用户切走焦点时 commit）
          if (!armedRef.current) {
            armedRef.current = true;
          }
        }}
        className="w-full cursor-pointer appearance-none rounded-full"
        style={{
          height: "4px",
          backgroundColor: "var(--bg-tertiary)",
          outline: "none",
        }}
      />
    </div>
  );
}

// =============================================================
// 风格预览卡片
// =============================================================
function StyleCard({
  meta,
  active,
  appearance,
  onClick,
}: {
  meta: StyleMeta;
  active: boolean;
  appearance: AppearanceSettingsType;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex flex-col items-stretch gap-1.5 rounded-md p-1.5 transition-hover"
      style={{
        backgroundColor: active ? "var(--selected)" : "transparent",
        border: active
          ? "1px solid var(--system-blue)"
          : "1px solid var(--border-subtle)",
        cursor: "pointer",
      }}
      title={meta.description}
    >
      <div
        className="relative h-20 w-full overflow-hidden rounded"
        style={{
          // 模拟"桌面 + 窗口"效果
          background:
            "linear-gradient(135deg, #1e293b 0%, #0f172a 50%, #4c1d95 100%)",
        }}
      >
        <div
          className="absolute inset-0 flex items-center justify-center"
          style={{ padding: "10px 8px" }}
        >
          <SearchBoxStylePreview
            style={meta.key}
            appearance={appearance}
            compact
          />
        </div>
      </div>
      <div className="text-center">
        <div
          className="text-xs"
          style={{
            color: "var(--text-primary)",
            fontWeight: active ? 600 : 500,
          }}
        >
          {meta.name}
        </div>
      </div>
    </button>
  );
}

/**
 * ShortcutSettings - 快捷键设置
 *
 * 提供两种快捷键模式（用户可切换，立即生效）：
 *
 * ① 单次按键（默认）—— 走 tauri-plugin-global-shortcut
 *   - Ctrl+Alt+Space  → 唤出 / 隐藏搜索面板
 *   - Ctrl+Shift+Space → 唤出 / 隐藏主窗口
 *
 *   为什么不用 Alt+Space / Ctrl+Space？
 *   - Alt+Space 是 Windows 系统菜单保留键
 *   - Ctrl+Space 是中文输入法切换键
 *   - 这两个走 RegisterHotKey 注册会被系统拒绝
 *
 * ② 双击按键 —— 走 LL 钩子监听修饰键
 *   - 双击 Ctrl → 唤出 / 隐藏主窗口
 *   - 双击 Alt  → 唤出 / 隐藏搜索框
 *
 *   适合想避开系统保留键冲突、又不想按组合键的用户
 */
import { useState } from "react";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { Section, Row, Toggle } from "./ui";
import { toMessage } from "../../utils/error";
import { register, unregister } from "@tauri-apps/plugin-global-shortcut";

type ShortcutMode = "single" | "double";

export function ShortcutSettings() {
  const { settings, update } = useSettingsStore();
  const [recording, setRecording] = useState<null | "search" | "main">(null);
  const [error, setError] = useState<string | null>(null);
  const s = settings.shortcuts;
  const mode: ShortcutMode = s.mode ?? "single";

  const handleModeChange = async (next: ShortcutMode) => {
    if (next === mode) return;
    setError(null);
    // 设置更新会自动通过 useSettingsStore.update 触发 set_shortcut_mode
    // → Rust 端立即切换钩子/插件，无需重启
    await update({ shortcuts: { ...s, mode: next } });
  };

  const handleRecord = (which: "search" | "main") => {
    setRecording(which);
    setError(null);
  };

  const handleKeyDown = async (e: React.KeyboardEvent) => {
    if (!recording) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.key === "Escape") {
      setRecording(null);
      return;
    }

    // 构造快捷键字符串
    const parts: string[] = [];
    if (e.ctrlKey) parts.push("Ctrl");
    if (e.altKey) parts.push("Alt");
    if (e.shiftKey) parts.push("Shift");
    if (e.metaKey) parts.push("Meta");

    let key = e.key;
    if (key === " ") key = "Space";
    else if (key.length === 1) key = key.toUpperCase();
    else if (key === "ArrowUp") key = "Up";
    else if (key === "ArrowDown") key = "Down";
    else if (key === "ArrowLeft") key = "Left";
    else if (key === "ArrowRight") key = "Right";

    // 必须有非修饰键
    if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;

    parts.push(key);
    const shortcut = parts.join("+");

    // 取消旧的
    try {
      if (recording === "search") {
        await unregister(s.searchShortcut);
        await register(shortcut, () => {});
      } else {
        await unregister(s.mainWindowShortcut);
        await register(shortcut, () => {});
      }
    } catch (e) {
      setError(toMessage(e));
      setRecording(null);
      return;
    }

    await update({
      shortcuts: {
        ...s,
        [recording === "search" ? "searchShortcut" : "mainWindowShortcut"]:
          shortcut,
      },
    });
    setRecording(null);
  };

  return (
    <div
      className="flex flex-col gap-6"
      onKeyDown={handleKeyDown}
      tabIndex={-1}
    >
      {/* ===== 模式选择 ===== */}
      <Section title="快捷键模式">
        <div className="flex flex-col gap-3 px-1">
          <ModeOption
            id="mode-single"
            label="单次按键（默认）"
            description={
              <>
                按一次组合键即可唤出窗口。组合键可在下方自定义。
                <br />
                <span className="text-2xs opacity-70">
                  默认：搜索框 = {s.searchShortcut}，主窗口 = {s.mainWindowShortcut}
                </span>
              </>
            }
            checked={mode === "single"}
            onChange={() => handleModeChange("single")}
          />
          <ModeOption
            id="mode-double"
            label="双击按键"
            description={
              <>
                双击修饰键唤出窗口，避开系统保留的组合键冲突。
                <br />
                <span className="text-2xs opacity-70">
                  默认：双击 <Kbd>Ctrl</Kbd> 唤主窗口，双击 <Kbd>Alt</Kbd> 唤搜索框。
                </span>
              </>
            }
            checked={mode === "double"}
            onChange={() => handleModeChange("double")}
          />
        </div>
        <div
          className="mt-2 rounded-md px-3 py-2 text-2xs"
          style={{
            backgroundColor: "var(--bg-tertiary)",
            color: "var(--text-tertiary)",
          }}
        >
          💡 切换后<strong>立即生效</strong>，无需重启应用。
        </div>
      </Section>

      {/* ===== 启用开关 + 自定义组合键（仅 single 模式） ===== */}
      <Section title="全局快捷键">
        <Row
          label="启用全局快捷键"
          description="关闭后，所有快捷键（单次组合键 / 双击修饰键）都不再被 Apps 拦截"
        >
          <Toggle
            checked={s.enabledGlobalShortcuts}
            onChange={(v) =>
              update({ shortcuts: { ...s, enabledGlobalShortcuts: v } })
            }
          />
        </Row>

        {mode === "single" ? (
          <>
            <Row
              label="搜索面板"
              description="按此组合键唤出 / 隐藏搜索面板"
            >
              <ShortcutButton
                shortcut={s.searchShortcut}
                isRecording={recording === "search"}
                onClick={() => handleRecord("search")}
              />
            </Row>
            <Row
              label="主窗口"
              description="按此组合键显示 / 隐藏主窗口"
            >
              <ShortcutButton
                shortcut={s.mainWindowShortcut}
                isRecording={recording === "main"}
                onClick={() => handleRecord("main")}
              />
            </Row>
            {recording && (
              <div
                className="border-t px-4 py-2 text-xs"
                style={{
                  color: "var(--system-blue)",
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--bg-tertiary)",
                }}
              >
                请按下新的组合键…（按 Esc 取消）
              </div>
            )}
          </>
        ) : (
          <div
            className="rounded-md px-4 py-3 text-xs"
            style={{
              backgroundColor: "var(--bg-tertiary)",
              color: "var(--text-secondary)",
            }}
          >
            <div className="mb-1 font-medium" style={{ color: "var(--text-primary)" }}>
              双击模式生效中
            </div>
            <div>• <Kbd>Ctrl</Kbd> + <Kbd>Ctrl</Kbd>（间隔 ≤ 350ms）→ 切换主窗口</div>
            <div>• <Kbd>Alt</Kbd> + <Kbd>Alt</Kbd>（间隔 ≤ 350ms）→ 切换搜索框</div>
            <div className="mt-2 text-2xs opacity-70">
              提示：双击时按住的修饰键必须松开后再按下第二次才会被识别为双击。
            </div>
          </div>
        )}

        {error && (
          <div
            className="border-t px-4 py-2 text-xs"
            style={{
              color: "var(--system-red)",
              borderColor: "var(--border-subtle)",
              backgroundColor: "var(--bg-tertiary)",
            }}
          >
            {error}
          </div>
        )}
      </Section>

      <div
        className="rounded-md p-3 text-xs"
        style={{
          backgroundColor: "var(--bg-tertiary)",
          color: "var(--text-tertiary)",
        }}
      >
        <strong>提示：</strong>部分组合键可能与系统或其他应用冲突。如注册失败，请尝试其他组合，或切换到「双击按键」模式。
      </div>
    </div>
  );
}

// =============================================================
// 内部小组件
// =============================================================

function ModeOption({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description: React.ReactNode;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-start gap-3 rounded-md p-3 transition-colors"
      style={{
        backgroundColor: checked
          ? "color-mix(in srgb, var(--system-blue) 12%, transparent)"
          : "var(--bg-tertiary)",
        border: `1px solid ${
          checked ? "var(--system-blue)" : "transparent"
        }`,
      }}
    >
      <input
        type="radio"
        id={id}
        name="shortcutMode"
        checked={checked}
        onChange={onChange}
        className="mt-0.5 h-4 w-4 cursor-pointer accent-blue-500"
        style={{ accentColor: "var(--system-blue)" }}
      />
      <div className="flex-1">
        <div
          className="text-sm font-medium"
          style={{ color: "var(--text-primary)" }}
        >
          {label}
        </div>
        <div
          className="mt-1 text-xs leading-relaxed"
          style={{ color: "var(--text-secondary)" }}
        >
          {description}
        </div>
      </div>
    </label>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd
      className="mx-0.5 inline-flex h-4 min-w-[18px] items-center justify-center rounded px-1 font-mono text-2xs"
      style={{
        backgroundColor: "var(--bg-secondary)",
        color: "var(--text-primary)",
        border: "1px solid var(--border-subtle)",
        boxShadow: "0 1px 0 var(--border-subtle)",
      }}
    >
      {children}
    </kbd>
  );
}

function ShortcutButton({
  shortcut,
  isRecording,
  onClick,
}: {
  shortcut: string;
  isRecording: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-md px-3 py-1 font-mono text-xs transition-colors"
      style={{
        backgroundColor: isRecording
          ? "var(--system-blue)"
          : "var(--bg-tertiary)",
        color: isRecording ? "#fff" : "var(--text-primary)",
        border: "1px solid var(--border-subtle)",
        minWidth: "100px",
      }}
    >
      {isRecording ? "按下新组合键…" : shortcut}
    </button>
  );
}

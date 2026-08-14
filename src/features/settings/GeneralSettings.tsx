/**
 * GeneralSettings - 通用设置
 *
 * 分组：
 * 1. 启动 / 行为
 * 2. 窗口行为（永远置顶 / 锁定尺寸 / 固定位置 / 永远居中 / 边缘吸附 / 失焦隐藏 / 边缘自动隐藏）
 *
 * 搜索相关设置已移到「搜索」标签页
 */
import { useSettingsStore } from "../../stores/useSettingsStore";
import { applyWindowSettings, setAutoStart } from "../../services/sysService";
import { toMessage } from "../../utils/error";

export function GeneralSettings() {
  const { settings, update } = useSettingsStore();
  const g = settings.general;

  /**
   * 切换"窗口相关"开关
   * - 同步修改新字段 + 旧字段（双向兼容，避免老用户设置被重置）
   * - 立即应用窗口设置
   */
  const handleToggleBlurHide = async (
    field: "hideMainOnBlur" | "hideSearchOnBlur" | "hideSettingsOnBlur",
  ) => {
    try {
      const next = { ...g, [field]: !g[field] };
      // 同步旧字段（向后兼容）
      if (field === "hideSearchOnBlur") {
        next.blurOnLostFocus = next.hideSearchOnBlur;
      }
      await update({ general: next });
    } catch (e) {
      window.alert(`更新失败：${toMessage(e)}`);
    }
  };

  const handleToggle = async <K extends keyof typeof g>(key: K) => {
    try {
      const next = { ...g, [key]: !g[key] };
      await update({ general: next });
      // 窗口相关设置立即生效
      if (isWindowKey(key)) {
        await applyWindowSettings("main").catch((e) => {
          console.warn("应用窗口设置失败:", toMessage(e));
        });
      }

      // ===== 开机自启动：必须真正写注册表 =====
      // 之前只 update 了 settings 没用，必须显式调 setAutoStart
      // 否则注册表里没东西，重启电脑后 app 不会自启
      if (key === "launchAtStartup") {
        try {
          const status = await setAutoStart(next.launchAtStartup);
          console.info(
            `[GeneralSettings] 开机自启动已${next.launchAtStartup ? "启用" : "禁用"}（注册表已同步）`,
            status,
          );

          // 启用后，如果注册表里的路径文件已不存在，弹窗提示用户
          // （这种情况一般是 release 模式被卸载/重装后旧路径残留）
          if (next.launchAtStartup && status.path && !status.pathExists) {
            window.alert(
              `⚠️ 开机自启动已写入注册表，但注册表里的路径文件已不存在：\n${status.path}\n\n` +
                `这通常是因为重新安装或卸载后旧路径残留。\n` +
                `请重新 build 后再开自启动，否则重启电脑会启动失败。`,
            );
          }
        } catch (e) {
          // 回滚 UI 状态：toggle 回到原值
          console.error("[GeneralSettings] setAutoStart 失败，回滚 UI:", e);
          await update({
            general: { ...g, launchAtStartup: !next.launchAtStartup },
          }).catch(() => {
            /* 二次回滚失败也不报错，避免弹窗嵌套 */
          });
          window.alert(
            `设置开机自启动失败：${toMessage(e)}\n\n` +
              `可能原因：\n` +
              `1. 注册表写入被防病毒软件拦截\n` +
              `2. 当前 exe 路径不存在（请重新 build 后再试）\n` +
              `3. 权限不足（试试右键以管理员身份运行）`,
          );
        }
      }
    } catch (e) {
      window.alert(`更新失败：${toMessage(e)}`);
    }
  };

  return (
    <div className="space-y-8">
      {/* 启动 / 行为 */}
      <Section title="启动与行为">
        <Toggle
          label="开机自启动"
          hint="系统启动时自动运行（最小化到托盘）"
          checked={g.launchAtStartup}
          onChange={() => handleToggle("launchAtStartup")}
        />
        <Toggle
          label="关闭时最小化到托盘"
          hint="点击关闭按钮时隐藏到托盘，不退出进程"
          checked={g.minimizeToTray}
          onChange={() => handleToggle("minimizeToTray")}
        />
        <Toggle
          label="在任务栏显示"
          hint="主窗口是否出现在 Windows 任务栏"
          checked={g.showInTaskbar}
          onChange={() => handleToggle("showInTaskbar")}
        />
      </Section>

      {/* 失焦隐藏 — 按窗口粒度独立勾选 */}
      <Section title="失焦时隐藏">
        <SectionHint>
          开启后，指定窗口失去焦点时会自动隐藏（按下全局快捷键可重新唤起）。
          三个窗口可独立选择；推荐至少开启搜索框。
        </SectionHint>
        <Toggle
          label="主窗口"
          hint="主窗口失焦时自动隐藏（开启后点其他窗口会收起主窗口）"
          checked={g.hideMainOnBlur}
          onChange={() => handleToggleBlurHide("hideMainOnBlur")}
        />
        <Toggle
          label="搜索面板"
          hint="搜索面板失焦时自动隐藏（类似 Spotlight 行为，推荐开启）"
          checked={g.hideSearchOnBlur}
          onChange={() => handleToggleBlurHide("hideSearchOnBlur")}
        />
        <Toggle
          label="设置窗口"
          hint="设置窗口失焦时自动隐藏"
          checked={g.hideSettingsOnBlur}
          onChange={() => handleToggleBlurHide("hideSettingsOnBlur")}
        />
      </Section>

      {/* 窗口行为 */}
      <Section title="窗口">
        <Toggle
          label="永远置顶"
          hint="主窗口始终显示在其他窗口之上"
          checked={g.alwaysOnTop}
          onChange={() => handleToggle("alwaysOnTop")}
        />
        <Toggle
          label="锁定尺寸"
          hint="禁止用户拖拽调整窗口大小"
          checked={g.lockWindowSize}
          onChange={() => handleToggle("lockWindowSize")}
        />
        <Toggle
          label="固定位置"
          hint="开启后不记忆窗口位置（每次启动都恢复到默认位置）"
          checked={g.windowFixedPosition}
          onChange={() => handleToggle("windowFixedPosition")}
        />
        <Toggle
          label="永远居中"
          hint="窗口始终在屏幕中央显示"
          checked={g.windowAlwaysCenter}
          onChange={() => handleToggle("windowAlwaysCenter")}
        />
        <Toggle
          label="边缘吸附"
          hint="拖动窗口贴近屏幕边缘时自动吸附（即将上线）"
          checked={g.windowEdgeSnap}
          onChange={() => handleToggle("windowEdgeSnap")}
          disabled
        />
        <Toggle
          label="停靠在桌面边缘时自动隐藏"
          hint="窗口贴在屏幕边缘时自动收起，鼠标移过去再展开（即将上线）"
          checked={g.windowHideAtEdge}
          onChange={() => handleToggle("windowHideAtEdge")}
          disabled
        />
      </Section>
    </div>
  );
}

/** 判断 key 是否是窗口相关（需要立即生效） */
function isWindowKey(key: string): boolean {
  return (
    key === "alwaysOnTop" ||
    key === "lockWindowSize" ||
    key === "windowFixedPosition" ||
    key === "windowAlwaysCenter"
  );
}

// =============================================================
// 内部小组件
// =============================================================

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h3
        className="mb-3 text-sm font-medium"
        style={{ color: "var(--text-secondary)" }}
      >
        {title}
      </h3>
      <div className="space-y-1.5">{children}</div>
    </section>
  );
}

/** 分组顶部的小灰字说明（区别于每个 Toggle 自己的 hint） */
function SectionHint({ children }: { children: React.ReactNode }) {
  return (
    <p
      className="mb-2 text-2xs leading-relaxed"
      style={{ color: "var(--text-tertiary, rgba(0,0,0,0.45))" }}
    >
      {children}
    </p>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
}) {
  return (
    <label
      className="flex items-center justify-between rounded-md px-3 py-2.5 transition-hover"
      style={{
        backgroundColor: "var(--hover, rgba(0,0,0,0.03))",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.5 : 1,
      }}
      onMouseEnter={(e) => {
        if (disabled) return;
        e.currentTarget.style.backgroundColor = "var(--hover-strong, rgba(0,0,0,0.06))";
      }}
      onMouseLeave={(e) => {
        if (disabled) return;
        e.currentTarget.style.backgroundColor = "var(--hover, rgba(0,0,0,0.03))";
      }}
    >
      <div>
        <div className="text-sm" style={{ color: "var(--text-primary)" }}>
          {label}
        </div>
        {hint && (
          <div
            className="mt-0.5 text-xs"
            style={{ color: "var(--text-tertiary, rgba(0,0,0,0.45))" }}
          >
            {hint}
          </div>
        )}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={onChange}
        className="relative h-5 w-9 shrink-0 rounded-full transition-colors"
        style={{
          backgroundColor: checked
            ? "var(--accent, #007AFF)"
            : "rgba(0,0,0,0.18)",
        }}
      >
        <span
          className="absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform"
          style={{ left: checked ? "18px" : "2px" }}
        />
      </button>
    </label>
  );
}

/**
 * SettingsWindow - 设置窗口（macOS 风格）
 *
 * 布局：左侧 sidebar 切换分类 + 右侧内容区
 * 支持：通用、快捷键、外观、搜索、数据、关于
 */
import { useState } from "react";
import { Titlebar } from "../../components/macos/Titlebar";
import { GeneralSettings } from "./GeneralSettings";
import { ShortcutSettings } from "./ShortcutSettings";
import { AppearanceSettings } from "./AppearanceSettings";
import { SearchSettings } from "./SearchSettings";
import { DataSettings } from "./DataSettings";
import { AboutSettings } from "./AboutSettings";

type Section =
  | "general"
  | "shortcuts"
  | "appearance"
  | "search"
  | "data"
  | "about";

const SECTIONS: { id: Section; label: string; icon: string }[] = [
  { id: "general", label: "通用", icon: "gear" },
  { id: "shortcuts", label: "快捷键", icon: "keyboard" },
  { id: "appearance", label: "外观", icon: "paint" },
  { id: "search", label: "搜索", icon: "search" },
  { id: "data", label: "数据", icon: "disk" },
  { id: "about", label: "关于", icon: "info" },
];

export function SettingsWindow() {
  const [section, setSection] = useState<Section>("general");

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <Titlebar title="Apps — 设置" />
      <div
        className="flex flex-1 overflow-hidden"
        style={{ backgroundColor: "var(--bg-primary)" }}
      >
        {/* 左侧分类侧边栏 */}
        <aside
          className="flex w-44 shrink-0 flex-col gap-0.5 border-r p-2"
          style={{
            backgroundColor: "var(--bg-secondary)",
            borderColor: "var(--border-subtle)",
          }}
        >
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              className="flex items-center gap-2 rounded-md px-3 py-1.5 text-left text-sm transition-colors"
              style={{
                backgroundColor:
                  section === s.id ? "var(--selected)" : "transparent",
                color:
                  section === s.id
                    ? "var(--text-primary)"
                    : "var(--text-secondary)",
              }}
              onMouseEnter={(e) => {
                if (section !== s.id) {
                  e.currentTarget.style.backgroundColor = "var(--hover)";
                }
              }}
              onMouseLeave={(e) => {
                if (section !== s.id) {
                  e.currentTarget.style.backgroundColor = "transparent";
                }
              }}
            >
              <SectionIcon name={s.icon} />
              <span>{s.label}</span>
            </button>
          ))}
        </aside>

        {/* 右侧内容区 */}
        <main className="flex-1 overflow-y-auto p-6">
          {section === "general" && <GeneralSettings />}
          {section === "shortcuts" && <ShortcutSettings />}
          {section === "appearance" && <AppearanceSettings />}
          {section === "data" && <DataSettings />}
          {section === "search" && <SearchSettings />}
          {section === "about" && <AboutSettings />}
        </main>
      </div>
    </div>
  );
}

function SectionIcon({ name }: { name: string }) {
  const common = {
    viewBox: "0 0 16 16",
    width: 14,
    height: 14,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.4,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  switch (name) {
    case "gear":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="2.2" />
          <path d="M8 1.5v2 M8 12.5v2 M1.5 8h2 M12.5 8h2 M3.3 3.3l1.4 1.4 M11.3 11.3l1.4 1.4 M3.3 12.7l1.4-1.4 M11.3 4.7l1.4-1.4" />
        </svg>
      );
    case "keyboard":
      return (
        <svg {...common}>
          <rect x="1.5" y="4" width="13" height="8" rx="1.2" />
          <path d="M3 7h.01 M6 7h.01 M9 7h.01 M12 7h.01 M3 9.5h.01 M6 9.5h.01 M9 9.5h.01 M12 9.5h.01" />
          <path d="M5 11.5h6" />
        </svg>
      );
    case "paint":
      return (
        <svg {...common}>
          <path d="M8 1.5a6 6 0 0 0-3.5 10.9c.4.3.6.7.6 1.2v.4a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1v-.4c0-.5.2-.9.6-1.2A6 6 0 0 0 8 1.5Z" />
          <circle cx="5.5" cy="6" r="0.6" fill="currentColor" />
          <circle cx="10" cy="7" r="0.6" fill="currentColor" />
          <circle cx="7" cy="9" r="0.6" fill="currentColor" />
        </svg>
      );
    case "disk":
      return (
        <svg {...common}>
          <ellipse cx="8" cy="3.5" rx="6" ry="2" />
          <path d="M2 3.5v9c0 1.1 2.7 2 6 2s6-.9 6-2v-9" />
          <path d="M2 8c0 1.1 2.7 2 6 2s6-.9 6-2" />
        </svg>
      );
    case "info":
      return (
        <svg {...common}>
          <circle cx="8" cy="8" r="6" />
          <path d="M8 7.5v3.5" />
          <circle cx="8" cy="5.5" r="0.6" fill="currentColor" />
        </svg>
      );
    case "search":
      return (
        <svg {...common}>
          <circle cx="7" cy="7" r="4.5" />
          <path d="M10.5 10.5 L14 14" strokeLinecap="round" />
        </svg>
      );
    default:
      return null;
  }
}

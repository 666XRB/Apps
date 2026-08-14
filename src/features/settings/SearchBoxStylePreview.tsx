/**
 * SearchBoxStylePreview - 搜索框风格的视觉预览
 *
 * 复刻 SearchPanel 里 `getStyleProps` 的视觉效果，用于外观设置面板。
 * 共享一份样式定义，避免样式漂移。
 */
import type {
  SearchBoxStyle,
  AppearanceSettings,
} from "../../types/settings";

interface PreviewProps {
  style: SearchBoxStyle;
  appearance: AppearanceSettings;
  /** 紧凑模式：用于小卡片内（外观设置） */
  compact?: boolean;
}

export function SearchBoxStylePreview({
  style,
  appearance,
  compact = false,
}: PreviewProps) {
  const props = getStyleProps(style, appearance);
  const h = compact ? 28 : 52;
  const fontSize = compact ? 9 : 13;

  return (
    <div
      className="flex w-full items-center gap-1.5 overflow-hidden"
      style={{
        height: h,
        padding: compact ? "0 6px" : "0 16px",
        ...props.box,
      }}
    >
      {/* 左侧图标 */}
      <span
        className="shrink-0"
        style={{
          color: props.iconWrap?.color ?? "rgba(255,255,255,0.5)",
          fontSize: compact ? 9 : 12,
        }}
      >
        {style === "sakura" ? "🌸" : "🔍"}
      </span>

      {/* 中间占位文字 */}
      <span
        className="flex-1 truncate"
        style={{
          ...props.input,
          fontSize,
        }}
      >
        {compact ? "搜索" : "搜索应用、文件、网址…"}
      </span>

      {/* 右侧装饰：只 sakura 主题展示 ↵ 图标，呼应"浅色清新"主题 */}
      {style === "sakura" && !compact && (
        <span
          className="text-2xs"
          style={{
            color: "rgba(220, 80, 130, 0.6)",
          }}
        >
          ↵
        </span>
      )}
    </div>
  );
}

// =============================================================
// 与 SearchPanel 共享的样式定义（独立小函数，避免循环依赖）
// 6 种主题：minimal / glass / ios / aurora / sunset / sakura
// 同步使用 applyOpacity 工具，确保设置面板预览与实际搜索框**完全一致**
// =============================================================

/** 把 rgba 字符串的 alpha 乘以 `factor`（0.4-1.0） */
function applyOpacity(rgba: string, factor: number): string {
  const m = rgba.match(/^rgba?\(([^)]+)\)$/);
  if (!m) return rgba;
  const parts = m[1].split(",").map((s) => s.trim());
  if (parts.length < 4) return rgba;
  const baseAlpha = parseFloat(parts[3]);
  if (isNaN(baseAlpha)) return rgba;
  const newAlpha = Math.max(0, Math.min(1, baseAlpha * factor));
  return `rgba(${parts[0]}, ${parts[1]}, ${parts[2]}, ${newAlpha.toFixed(3)})`;
}

/** 把渐变字符串里所有 rgba() 颜色的 alpha 都乘以 `factor` */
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
  input: React.CSSProperties;
  iconWrap?: React.CSSProperties;
} {
  // **与 SearchPanel 完全同步**：所有 6 个主题统一响应 searchBoxOpacity/Blur/BorderRadius
  const op = a.searchBoxOpacity ?? 0.5;
  const radius = a.searchBoxBorderRadius ?? 12;
  const blur = a.searchBoxBlur ?? 32;
  switch (style) {
    case "minimal":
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
      };

    case "glass":
      return {
        box: {
          backgroundColor: `rgba(20, 20, 22, ${op.toFixed(3)})`,
          border: "1px solid rgba(255, 255, 255, 0.12)",
          borderRadius: radius,
          boxShadow:
            "0 8px 32px rgba(0, 0, 0, 0.4), 0 0 0 1px rgba(255,255,255,0.04) inset",
          backdropFilter: `blur(${blur}px) saturate(180%)`,
          WebkitBackdropFilter: `blur(${blur}px) saturate(180%)`,
        },
        input: { color: "rgba(255, 255, 255, 0.95)" },
        iconWrap: { color: "rgba(255, 255, 255, 0.5)" },
      };

    case "ios":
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
      };

    case "aurora":
      return {
        box: {
          backgroundColor: applyOpacity("rgba(20, 16, 48, 0.85)", op),
          backgroundImage: applyOpacityToGradient(
            "linear-gradient(135deg, rgba(35, 20, 80, 0.75) 0%, rgba(10, 40, 80, 0.7) 45%, rgba(15, 80, 90, 0.6) 100%)",
            op,
          ),
          border: "1px solid rgba(120, 220, 200, 0.35)",
          borderRadius: radius,
          boxShadow:
            "0 0 50px rgba(80, 200, 220, 0.18), 0 0 80px rgba(120, 80, 220, 0.14), 0 12px 40px rgba(0, 0, 0, 0.45), inset 0 0 0 1px rgba(160, 240, 220, 0.1)",
          backdropFilter: `blur(${blur}px) saturate(180%)`,
          WebkitBackdropFilter: `blur(${blur}px) saturate(180%)`,
        },
        input: { color: "rgba(235, 250, 255, 0.96)" },
        iconWrap: { color: "rgba(140, 230, 220, 0.85)" },
      };

    case "sunset":
      return {
        box: {
          backgroundColor: applyOpacity("rgba(60, 30, 50, 0.78)", op),
          backgroundImage: applyOpacityToGradient(
            "linear-gradient(135deg, rgba(80, 30, 70, 0.75) 0%, rgba(180, 80, 90, 0.6) 50%, rgba(255, 160, 100, 0.55) 100%)",
            op,
          ),
          border: "1px solid rgba(255, 200, 120, 0.45)",
          borderRadius: radius,
          boxShadow:
            "0 0 50px rgba(255, 160, 100, 0.18), 0 0 80px rgba(220, 100, 130, 0.16), 0 12px 40px rgba(0, 0, 0, 0.4), inset 0 0 0 1px rgba(255, 220, 150, 0.12)",
          backdropFilter: `blur(${blur}px) saturate(180%)`,
          WebkitBackdropFilter: `blur(${blur}px) saturate(180%)`,
        },
        input: { color: "rgba(255, 248, 235, 0.97)" },
        iconWrap: { color: "rgba(255, 210, 140, 0.9)" },
      };

    case "sakura":
      return {
        box: {
          backgroundColor: applyOpacity("rgba(255, 245, 250, 0.78)", op),
          backgroundImage: applyOpacityToGradient(
            "linear-gradient(135deg, rgba(255, 240, 245, 0.82) 0%, rgba(252, 230, 240, 0.75) 50%, rgba(248, 220, 235, 0.7) 100%)",
            op,
          ),
          border: "1px solid rgba(255, 150, 190, 0.5)",
          borderRadius: radius,
          boxShadow:
            "0 8px 32px rgba(220, 120, 160, 0.22), 0 0 60px rgba(255, 180, 210, 0.18), inset 0 0 0 1px rgba(255, 255, 255, 0.5)",
          backdropFilter: `blur(${blur}px) saturate(160%)`,
          WebkitBackdropFilter: `blur(${blur}px) saturate(160%)`,
        },
        input: { color: "rgba(80, 30, 50, 0.95)" },
        iconWrap: { color: "rgba(220, 80, 130, 0.9)" },
      };

    default:
      return getStyleProps("glass", a);
  }
}

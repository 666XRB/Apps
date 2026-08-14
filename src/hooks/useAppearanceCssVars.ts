/**
 * 把 settings.appearance 中的"窗口外观"字段实时写入 CSS 变量
 *
 * 立即生效，不需刷新：
 * - --window-border-radius
 * - --window-opacity
 * - --search-box-border-radius
 * - --search-box-opacity
 * - --search-box-blur
 */
import { useEffect } from "react";
import { useSettingsStore } from "../stores/useSettingsStore";

export function useAppearanceCssVars() {
  const a = useSettingsStore((s) => s.settings.appearance);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(
      "--window-border-radius",
      `${a.windowBorderRadius}px`,
    );
    root.style.setProperty("--window-opacity", String(a.windowOpacity));
    root.style.setProperty(
      "--search-box-border-radius",
      `${a.searchBoxBorderRadius}px`,
    );
    root.style.setProperty(
      "--search-box-opacity",
      String(a.searchBoxOpacity),
    );
    root.style.setProperty(
      "--search-box-blur",
      `${a.searchBoxBlur}px`,
    );
  }, [
    a.windowBorderRadius,
    a.windowOpacity,
    a.searchBoxBorderRadius,
    a.searchBoxOpacity,
    a.searchBoxBlur,
  ]);
}

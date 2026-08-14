/**
 * 通用工具：判断元素是否被标记为不可拖拽
 * 用于在 Titlebar 区域里区分"可拖拽"和"不可拖拽"子元素
 */
export function isDraggable(el: HTMLElement | null): boolean {
  if (!el) return false;
  // Tauri 自动给可拖拽区域加上 data-tauri-drag-region
  if (el.getAttribute("data-tauri-drag-region") === "true") return true;
  return false;
}

/**
 * utils/error.ts - 错误处理工具
 *
 * 问题背景：
 * - Tauri invoke 命令返回的 Err 会被前端 catch
 * - Rust 侧使用 #[derive(Serialize)] 把 AppError 序列化为字符串
 * - 所以前端 catch 到的 `e` 是 string，不是 Error 对象
 * - 之前用 `(e as Error).message` 取消息，结果变成 "undefined"
 *
 * 使用：
 *   try {
 *     await invoke("launch_app", { id });
 *   } catch (e) {
 *     showError(toMessage(e));
 *   }
 */

/** 把任意错误值转成可读字符串 */
export function toMessage(e: unknown): string {
  if (e == null) return "未知错误";
  if (typeof e === "string") return e;
  if (typeof e === "object") {
    // 1. 优先用 Error 自己的 message
    if (e instanceof Error && e.message) return e.message;
    // 2. Tauri 有时会传 { message, code } 形式
    const anyE = e as { message?: unknown; reason?: unknown; error?: unknown };
    if (typeof anyE.message === "string" && anyE.message) return anyE.message;
    if (typeof anyE.reason === "string" && anyE.reason) return anyE.reason;
    if (typeof anyE.error === "string" && anyE.error) return anyE.error;
    // 3. 兜底：JSON 序列化
    try {
      return JSON.stringify(e);
    } catch {
      return String(e);
    }
  }
  return String(e);
}

/** Tauri API 封装层
 *  - invokeCommand: 统一 invoke 入口，统一错误处理
 */
import { invoke } from "@tauri-apps/api/core";

export class InvokeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvokeError";
  }
}

/** 包装 invoke，自动把 Rust AppError 转为 Error */
export async function invokeCommand<T>(
  cmd: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    const msg = typeof e === "string" ? e : (e as Error)?.message ?? String(e);
    throw new InvokeError(msg);
  }
}

export type { Category, AppItem } from "../types/db";

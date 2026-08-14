/**
 * AddProjectDialog / EditProjectDialog - Sheet 风格
 *
 * 支持 4 种类型：application / folder / url / file
 * - application：路径输入 + 启动参数 + 工作目录
 * - folder：路径输入
 * - url：URL 输入（实时抓取 title + favicon 自动填充）
 * - file：路径输入
 *
 * ## URL 自动填充
 *
 * 选 "网址" 类型 + 输入 URL 后 800ms debounce：
 * 1. 调用 `fetch_website_info` 抓 HTML
 * 2. 拿到 title → 自动填名称（如果用户没改过）
 * 3. 拿到 favicon bytes → 实时预览图标 + 添加项目时存入 iconData
 * 4. 显示状态：检测中 / 成功 / 失败（带错误提示 + 重试按钮）
 */
import { useEffect, useRef, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import type { AppItem, ItemType } from "../../types/app-item";
import { useAppStore } from "../../stores/useAppStore";
import { toMessage } from "../../utils/error";
import {
  CATEGORY_UNCATEGORIZED_ID,
  type Category,
} from "../../types/category";

/** Rust 返回的 WebsiteInfo（对应 website_info::WebsiteInfo） */
interface WebsiteInfo {
  title: string;
  faviconBytes?: number[]; // Rust Vec<u8> → 数组
  faviconMime?: string;
}

interface ProjectDialogProps {
  open: boolean;
  /** 传入即编辑模式 */
  item?: AppItem | null;
  /** 预选分类（添加模式） */
  defaultCategoryId?: string;
  onClose: () => void;
  onSaved?: (item: AppItem) => void;
}

export function ProjectDialog({
  open,
  item,
  defaultCategoryId,
  onClose,
  onSaved,
}: ProjectDialogProps) {
  const isEdit = !!item;
  const { addProject, updateProject, categories } = useAppStore();

  const [type, setType] = useState<ItemType>("application");
  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  const [categoryId, setCategoryId] = useState(CATEGORY_UNCATEGORIZED_ID);
  const [arguments_, setArguments] = useState("");
  const [workingDir, setWorkingDir] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // ===== URL 自动填充相关状态 =====
  /** 抓取状态：'idle' | 'fetching' | 'success' | 'failed' */
  const [urlFetchState, setUrlFetchState] = useState<
    "idle" | "fetching" | "success" | "failed"
  >("idle");
  /** 抓取到的 favicon 预览 data URL */
  const [urlFaviconPreview, setUrlFaviconPreview] = useState<string | null>(
    null,
  );
  /** 抓取到的 title（用于和用户已填的 name 区分） */
  const [fetchedTitle, setFetchedTitle] = useState<string | null>(null);
  /** 抓取错误信息 */
  const [urlFetchError, setUrlFetchError] = useState<string | null>(null);
  /** 用户是否已经手动改过 name —— 改了就不再自动覆盖 */
  const nameTouchedByUser = useRef(false);
  /** debounce 句柄 */
  const urlDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 当前正在抓取的 URL（防止过期响应覆盖新值） */
  const urlFetchSeqRef = useRef(0);

  useEffect(() => {
    if (open) {
      if (item) {
        setType(item.type);
        setName(item.name);
        setPath(item.path);
        setCategoryId(item.categoryId);
        setArguments(item.arguments);
        setWorkingDir(item.workingDir);
        setIsPinned(item.isPinned);
        // 编辑模式不重置 touched 标记（如果用户已经开始编辑）
        nameTouchedByUser.current = false;
      } else {
        setType("application");
        setName("");
        setPath("");
        setCategoryId(defaultCategoryId ?? CATEGORY_UNCATEGORIZED_ID);
        setArguments("");
        setWorkingDir("");
        setIsPinned(false);
        nameTouchedByUser.current = false;
      }
      setError(null);
      setSubmitting(false);
      // 重置 URL 抓取状态
      setUrlFetchState("idle");
      setUrlFaviconPreview(null);
      setFetchedTitle(null);
      setUrlFetchError(null);
      if (urlDebounceRef.current) {
        clearTimeout(urlDebounceRef.current);
        urlDebounceRef.current = null;
      }
    }
    return () => {
      if (urlDebounceRef.current) {
        clearTimeout(urlDebounceRef.current);
      }
    };
  }, [open, item, defaultCategoryId]);

  if (!open) return null;

  const pickFile = async () => {
    if (type === "folder") {
      const picked = await openDialog({ directory: true, multiple: false });
      if (typeof picked === "string") {
        setPath(picked);
        if (!name) {
          const parts = picked.split(/[\\/]/).filter(Boolean);
          setName(parts[parts.length - 1] ?? "");
        }
      }
    } else if (type === "application" || type === "file") {
      const picked = await openDialog({
        directory: false,
        multiple: false,
        filters:
          type === "application"
            ? [
                { name: "应用", extensions: ["exe", "lnk", "msi"] },
                { name: "所有文件", extensions: ["*"] },
              ]
            : [{ name: "所有文件", extensions: ["*"] }],
      });
      if (typeof picked === "string") {
        setPath(picked);
        if (!name) {
          const parts = picked.split(/[\\/]/).filter(Boolean);
          setName((parts[parts.length - 1] ?? "").replace(/\.(exe|lnk|msi)$/i, ""));
        }
      }
    }
  };

  // ===== URL 实时抓取 =====
  // 触发条件：type=url + path 改变 + 不是打开 dialog 的瞬间 + URL 看起来合法
  const triggerUrlFetch = (url: string) => {
    // 清理上一次的 timer
    if (urlDebounceRef.current) {
      clearTimeout(urlDebounceRef.current);
    }
    if (!url.trim() || (!url.startsWith("http://") && !url.startsWith("https://"))) {
      // 不是合法 URL 不抓
      setUrlFetchState("idle");
      setUrlFetchError(null);
      setUrlFaviconPreview(null);
      setFetchedTitle(null);
      return;
    }
    // 800ms debounce —— 用户连续输入时只触发最后一次
    urlDebounceRef.current = setTimeout(() => {
      void doFetchUrl(url);
    }, 800);
  };

  const doFetchUrl = async (url: string) => {
    const seq = ++urlFetchSeqRef.current;
    setUrlFetchState("fetching");
    setUrlFetchError(null);
    try {
      const info = await invoke<WebsiteInfo>("fetch_website_info", { url });
      // 防过期：seq 已被新请求 +1 → 丢弃
      if (seq !== urlFetchSeqRef.current) return;

      setFetchedTitle(info.title || null);
      if (info.faviconBytes && info.faviconBytes.length > 0) {
        // 字节数组 → Uint8Array → base64 → data URL
        const bytes = new Uint8Array(info.faviconBytes);
        const b64 = bytesToBase64(bytes);
        const mime = info.faviconMime || "image/x-icon";
        setUrlFaviconPreview(`data:${mime};base64,${b64}`);
      } else {
        setUrlFaviconPreview(null);
      }
      // 自动填 name（仅当用户没改过）
      if (!nameTouchedByUser.current && info.title) {
        setName(info.title);
      }
      setUrlFetchState("success");
    } catch (e) {
      if (seq !== urlFetchSeqRef.current) return;
      setUrlFetchState("failed");
      setUrlFetchError(toMessage(e));
      setUrlFaviconPreview(null);
    }
  };

  const handlePathChange = (next: string) => {
    setPath(next);
    if (type === "url") {
      triggerUrlFetch(next);
    }
  };

  const handleTypeChange = (next: ItemType) => {
    setType(next);
    // 切换到非 url 类型时清掉 URL 抓取状态
    if (next !== "url") {
      if (urlDebounceRef.current) {
        clearTimeout(urlDebounceRef.current);
        urlDebounceRef.current = null;
      }
      setUrlFetchState("idle");
      setUrlFaviconPreview(null);
      setFetchedTitle(null);
      setUrlFetchError(null);
    } else {
      // 切到 url 类型，如果 path 已有值立即抓
      if (path.trim()) {
        triggerUrlFetch(path);
      }
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!name.trim()) {
      setError("名称不能为空");
      return;
    }
    if (!path.trim()) {
      setError("路径/URL 不能为空");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (isEdit && item) {
        await updateProject(item.id, {
          name,
          categoryId,
          path,
          arguments: arguments_,
          workingDir,
          isPinned,
        });
        onSaved?.({
          ...item,
          name,
          categoryId,
          path,
          arguments: arguments_,
          workingDir,
          isPinned,
        });
      } else {
        // 拼装 iconData：URL 类型如果有抓到 favicon 预览，提取 base64 部分作为 data URL
        let iconData: string | null = null;
        if (type === "url" && urlFaviconPreview) {
          iconData = urlFaviconPreview;
        }

        const created = await addProject({
          categoryId,
          name,
          type,
          path,
          arguments: arguments_,
          workingDir,
        });

        // 写入 iconData（仅 URL 类型且抓取成功时）
        if (iconData) {
          try {
            await updateProject(created.id, { iconData });
          } catch (e) {
            console.warn("写入 favicon 失败:", e);
          }
        }

        // 异步提取图标（针对本地文件：application/file/folder）
        if (type === "application" || type === "file" || type === "folder") {
          invoke<string | null>("extract_icon", {
            args: { filePath: path, force: false },
          })
            .then(async (iconDataLocal) => {
              if (iconDataLocal) {
                try {
                  await updateProject(created.id, { iconData: iconDataLocal });
                } catch (e) {
                  console.warn("写入图标失败:", e);
                }
              }
            })
            .catch((e) => {
              console.warn("图标提取失败:", e);
            });
        }
        onSaved?.(created);
      }
      onClose();
    } catch (e) {
      setError(toMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  const userCategories = categories.filter((c) => !c.isBuiltIn);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.4)" }}
      onClick={onClose}
    >
      <div
        className="animate-sheet-in w-[460px] max-w-[90vw] overflow-hidden rounded-lg shadow-lg"
        style={{
          backgroundColor: "var(--bg-primary)",
          color: "var(--text-primary)",
          boxShadow: "var(--shadow-lg)",
        }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
      >
        <form onSubmit={handleSubmit}>
          <div
            className="border-b border-border-subtle px-4 py-3 text-md font-semibold"
            style={{ color: "var(--text-primary)" }}
          >
            {isEdit ? "编辑项目" : "添加项目"}
          </div>

          <div className="space-y-3 p-4">
            {/* 类型选择 */}
            {!isEdit && (
              <div>
                <label
                  className="mb-1 block text-xs"
                  style={{ color: "var(--text-secondary)" }}
                >
                  类型
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["application", "📦 应用程序"],
                      ["folder", "📁 文件夹"],
                      ["url", "🌐 网址"],
                      ["file", "📄 文件"],
                    ] as [ItemType, string][]
                  ).map(([t, label]) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => handleTypeChange(t)}
                      className="rounded-sm px-3 py-1.5 text-xs transition-hover"
                      style={{
                        backgroundColor:
                          type === t ? "var(--selected)" : "var(--bg-secondary)",
                        color: "var(--text-primary)",
                        fontWeight: type === t ? 500 : 400,
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* 名称 */}
            <div>
              <label
                className="mb-1 block text-xs"
                style={{ color: "var(--text-secondary)" }}
              >
                名称
                {type === "url" && fetchedTitle && (
                  <span
                    className="ml-2 text-2xs"
                    style={{ color: "var(--text-tertiary)" }}
                  >
                    ✓ 已自动填入网站标题
                  </span>
                )}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => {
                  nameTouchedByUser.current = true;
                  setName(e.target.value);
                }}
                placeholder="显示名称"
                className="w-full rounded-sm px-3 py-2 text-sm"
                style={{ backgroundColor: "var(--bg-secondary)" }}
                autoFocus
              />
            </div>

            {/* 路径/URL */}
            <div>
              <label
                className="mb-1 block text-xs"
                style={{ color: "var(--text-secondary)" }}
              >
                {type === "url" ? "URL" : "路径"}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={path}
                  onChange={(e) => handlePathChange(e.target.value)}
                  placeholder={
                    type === "url" ? "https://example.com" : "C:\\Program Files\\..."
                  }
                  className="flex-1 rounded-sm px-3 py-2 text-sm"
                  style={{ backgroundColor: "var(--bg-secondary)" }}
                />
                {type !== "url" && (
                  <button
                    type="button"
                    onClick={pickFile}
                    className="rounded-sm px-3 py-2 text-sm transition-hover"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      color: "var(--text-primary)",
                    }}
                  >
                    浏览…
                  </button>
                )}
              </div>

              {/* URL 抓取状态行 —— 仅在 url 类型显示 */}
              {type === "url" && (
                <div
                  className="mt-1.5 flex items-center gap-2 text-2xs"
                  style={{ color: "var(--text-tertiary)" }}
                >
                  {urlFetchState === "fetching" && (
                    <>
                      <span
                        className="inline-block h-3 w-3 animate-spin rounded-full border-2"
                        style={{
                          borderColor: "var(--bg-quaternary, rgba(0,0,0,0.1))",
                          borderTopColor: "var(--system-blue)",
                        }}
                      />
                      <span>正在抓取网站信息…</span>
                    </>
                  )}
                  {urlFetchState === "success" && fetchedTitle && (
                    <span style={{ color: "var(--system-green, #34C759)" }}>
                      ✓ 已识别：{fetchedTitle}
                    </span>
                  )}
                  {urlFetchState === "failed" && (
                    <>
                      <span style={{ color: "var(--system-red)" }}>
                        ⚠ 抓取失败：{urlFetchError}
                      </span>
                      <button
                        type="button"
                        onClick={() => triggerUrlFetch(path)}
                        className="rounded px-1.5 py-0.5 text-2xs transition-hover"
                        style={{
                          color: "var(--system-blue)",
                          backgroundColor: "transparent",
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.backgroundColor = "var(--hover)";
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = "transparent";
                        }}
                      >
                        重试
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* 分类 */}
            <div>
              <label
                className="mb-1 block text-xs"
                style={{ color: "var(--text-secondary)" }}
              >
                分类
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full rounded-sm px-3 py-2 text-sm"
                style={{
                  backgroundColor: "var(--bg-secondary)",
                  color: "var(--text-primary)",
                }}
              >
                <option value={CATEGORY_UNCATEGORIZED_ID}>未分类</option>
                {userCategories.map((c: Category) => (
                  <option key={c.id} value={c.id}>
                    {c.icon} {c.name}
                  </option>
                ))}
              </select>
            </div>

            {/* 启动参数 + 工作目录（仅 application） */}
            {type === "application" && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    className="mb-1 block text-xs"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    启动参数
                  </label>
                  <input
                    type="text"
                    value={arguments_}
                    onChange={(e) => setArguments(e.target.value)}
                    placeholder="(可选)"
                    className="w-full rounded-sm px-3 py-2 text-sm"
                    style={{ backgroundColor: "var(--bg-secondary)" }}
                  />
                </div>
                <div>
                  <label
                    className="mb-1 block text-xs"
                    style={{ color: "var(--text-secondary)" }}
                  >
                    工作目录
                  </label>
                  <input
                    type="text"
                    value={workingDir}
                    onChange={(e) => setWorkingDir(e.target.value)}
                    placeholder="(可选)"
                    className="w-full rounded-sm px-3 py-2 text-sm"
                    style={{ backgroundColor: "var(--bg-secondary)" }}
                  />
                </div>
              </div>
            )}

            {/* 置顶 */}
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isPinned}
                onChange={(e) => setIsPinned(e.target.checked)}
              />
              <span style={{ color: "var(--text-secondary)" }}>置顶显示</span>
            </label>

            {error && (
              <div className="text-xs" style={{ color: "var(--system-red)" }}>
                {error}
              </div>
            )}
          </div>

          <div
            className="flex items-center justify-end gap-2 border-t border-border-subtle px-4 py-3"
            style={{ backgroundColor: "var(--bg-secondary)" }}
          >
            <button
              type="button"
              onClick={onClose}
              className="rounded-sm px-3 py-1.5 text-sm transition-hover"
              style={{ color: "var(--text-primary)" }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = "var(--hover)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = "transparent";
              }}
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-sm px-3 py-1.5 text-sm font-medium disabled:opacity-60"
              style={{ backgroundColor: "var(--system-blue)", color: "#fff" }}
            >
              {submitting ? "保存中…" : isEdit ? "保存" : "添加"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// =============================================================
// 工具：Uint8Array → base64（不依赖 Buffer，浏览器原生 API）
// =============================================================

function bytesToBase64(bytes: Uint8Array): string {
  // 用 btoa + chunk 处理（避免大文件 stack overflow）
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(
      ...bytes.subarray(i, Math.min(i + CHUNK, bytes.length)),
    );
  }
  return btoa(binary);
}

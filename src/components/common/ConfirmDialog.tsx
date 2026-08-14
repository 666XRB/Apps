/**
 * ConfirmDialog - macOS 风格确认对话框
 *
 * 替代 `window.confirm()`，避免浏览器原生丑陋样式。
 *
 * 用法：
 * ```tsx
 * <ConfirmDialog
 *   open={pending !== null}
 *   title="确认删除？"
 *   message="此操作无法撤销"
 *   details={<ItemPreview .../>}
 *   confirmLabel="删除"
 *   danger
 *   requireTyping
 *   onCancel={() => setPending(null)}
 *   onConfirm={() => { ...; setPending(null) }}
 * />
 * ```
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** 标题下的主要描述 */
  message: React.ReactNode;
  /** 详细说明 + 项目预览（任意 React 节点） */
  details?: React.ReactNode;
  /** 确认按钮文案，默认「确定」 */
  confirmLabel?: string;
  /** 取消按钮文案，默认「取消」 */
  cancelLabel?: string;
  /** 危险操作：确认按钮变红 */
  danger?: boolean;
  /**
   * 必须输入指定文字才能确认（防止严重误删）
   * - 字符串 = 要输入的文本
   * - true = 使用 item.name
   */
  requireTyping?: boolean | string;
  /** 默认聚焦在「取消」按钮（危险操作推荐） */
  cancelByDefault?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  details,
  confirmLabel = "确定",
  cancelLabel = "取消",
  danger = false,
  requireTyping = false,
  cancelByDefault = false,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const [typed, setTyped] = useState("");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 打开时初始化 + 聚焦
  useEffect(() => {
    if (!open) return;
    setTyped("");
    // 等待 DOM 渲染完成后再聚焦
    const t = setTimeout(() => {
      if (requireTyping) {
        inputRef.current?.focus();
      } else if (cancelByDefault) {
        cancelRef.current?.focus();
      } else {
        confirmRef.current?.focus();
      }
    }, 30);
    return () => clearTimeout(t);
  }, [open, requireTyping, cancelByDefault]);

  // ESC 取消
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      } else if (e.key === "Enter" && !requireTyping) {
        e.preventDefault();
        e.stopPropagation();
        onConfirm();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, onCancel, onConfirm, requireTyping]);

  if (!open) return null;

  const requiredText =
    typeof requireTyping === "string"
      ? requireTyping
      : requireTyping === true
        ? ""
        : "";

  const canConfirm = !requireTyping || typed === requiredText;

  return createPortal(
    <div
      className="fixed inset-0 z-[99999] flex items-center justify-center px-4"
      style={{
        backgroundColor: "rgba(0, 0, 0, 0.5)",
        backdropFilter: "blur(8px)",
        WebkitBackdropFilter: "blur(8px)",
        animation: "ctxmenu-in 120ms ease-out",
      }}
      onClick={onCancel}
      // 关键：阻止自身 pointerdown 冒泡
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="animate-sheet-in w-[440px] max-w-[94vw] overflow-hidden rounded-xl"
        style={{
          backgroundColor: "var(--bg-primary)",
          color: "var(--text-primary)",
          boxShadow:
            "0 0 0 1px var(--border-subtle), 0 24px 64px rgba(0,0,0,0.5), 0 8px 20px rgba(0,0,0,0.35)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5">
          {/* 标题 + 图标 */}
          <div className="flex items-start gap-3">
            <div
              className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
              style={{
                backgroundColor: danger
                  ? "rgba(255, 59, 48, 0.12)"
                  : "rgba(0, 122, 255, 0.12)",
                color: danger ? "var(--system-red)" : "var(--system-blue)",
              }}
            >
              <svg
                viewBox="0 0 16 16"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {danger ? (
                  <>
                    <path d="M8 1.5v8M8 12.5v0.1" />
                    <circle cx="8" cy="8" r="6.5" />
                  </>
                ) : (
                  <>
                    <circle cx="8" cy="8" r="6.5" />
                    <path d="M5.5 8l2 2 3.5-3.5" />
                  </>
                )}
              </svg>
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold leading-tight">
                {title}
              </h2>
              <div
                className="mt-1 text-sm leading-relaxed"
                style={{ color: "var(--text-secondary)" }}
              >
                {message}
              </div>
            </div>
          </div>

          {/* 详情区（项目预览等） */}
          {details && (
            <div
              className="mt-4 rounded-md p-3"
              style={{
                backgroundColor: "var(--bg-tertiary)",
                border: "1px solid var(--border-subtle)",
              }}
            >
              {details}
            </div>
          )}

          {/* 危险操作：要求输入指定文本 */}
          {requireTyping && (
            <div className="mt-4">
              <label
                className="mb-1.5 block text-2xs font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                {requiredText
                  ? `输入 "${requiredText}" 确认`
                  : "输入项目名称确认"}
              </label>
              <input
                ref={inputRef}
                type="text"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && canConfirm) {
                    e.preventDefault();
                    onConfirm();
                  }
                }}
                placeholder={requiredText || "项目名称"}
                className="w-full rounded px-3 py-2 text-sm"
                style={{
                  backgroundColor: "var(--bg-secondary)",
                  color: "var(--text-primary)",
                  outline: "none",
                  border: `1px solid ${typed && !canConfirm ? "var(--system-red)" : "var(--border-subtle)"}`,
                }}
              />
              {typed && !canConfirm && (
                <div
                  className="mt-1 text-2xs"
                  style={{ color: "var(--system-red)" }}
                >
                  输入内容不匹配
                </div>
              )}
            </div>
          )}
        </div>

        {/* 底部按钮 */}
        <div
          className="flex items-center justify-end gap-2 px-5 py-3"
          style={{
            backgroundColor: "var(--bg-secondary)",
            borderTop: "1px solid var(--border-subtle)",
          }}
        >
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="rounded-md px-3 py-1.5 text-sm transition-hover"
            style={{ color: "var(--text-primary)" }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "var(--hover)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "transparent";
            }}
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            disabled={!canConfirm}
            onClick={onConfirm}
            className="rounded-md px-4 py-1.5 text-sm font-medium transition-hover disabled:cursor-not-allowed disabled:opacity-50"
            style={{
              backgroundColor: danger
                ? "var(--system-red)"
                : "var(--system-blue)",
              color: "#ffffff",
            }}
            onMouseEnter={(e) => {
              if (canConfirm) {
                e.currentTarget.style.opacity = "0.88";
              }
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.opacity = "1";
            }}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * SupportAuthorDialog - 支持作者对话框
 *
 * 设计目标：macOS 风格的优雅弹层，支持微信/支付宝二选一展示收款码。
 *
 * 关键点：
 * - 走 createPortal 到 document.body，避免被 settings 滚动容器裁剪
 * - 收款码图片通过 `invoke('get_resource_path')` 拿本地绝对路径，
 *   再用 `convertFileSrc` 转 webview 可访问的 asset:// URL
 * - 切换支付方式有 fade 动效，避免硬切
 * - Esc 关闭、点击遮罩关闭、× 关闭三入口齐全
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { toMessage } from "../../utils/error";

type PayMethod = "wechat" | "alipay";

interface PayMethodInfo {
  id: PayMethod;
  name: string;
  /** tab 主色（与官方品牌色一致，强化识别） */
  accent: string;
  /** tab 背景渐变（hover 态） */
  accentSoft: string;
  /** 资源文件名（相对 src-tauri/resources/） */
  resource: string;
  /** 顶部图标（emoji 兜底，跨平台稳定） */
  icon: string;
  /** 收款码下方的提示文案 */
  hint: string;
}

const METHODS: PayMethodInfo[] = [
  {
    id: "wechat",
    name: "微信支付",
    accent: "#07C160",
    accentSoft: "rgba(7, 193, 96, 0.12)",
    resource: "resources/weixin.jpg",
    icon: "💚",
    hint: "打开微信扫一扫 → 对准二维码 → 输入金额",
  },
  {
    id: "alipay",
    name: "支付宝",
    accent: "#1677FF",
    accentSoft: "rgba(22, 119, 255, 0.12)",
    resource: "resources/zhifubao.jpg",
    icon: "💙",
    hint: "打开支付宝扫一扫 → 对准二维码 → 输入金额",
  },
];

export interface SupportAuthorDialogProps {
  open: boolean;
  onClose: () => void;
}

export function SupportAuthorDialog({ open, onClose }: SupportAuthorDialogProps) {
  const [method, setMethod] = useState<PayMethod>("wechat");
  /** 资源路径缓存：避免每次切换 method 都重新 invoke */
  const [dataUrls, setDataUrls] = useState<Partial<Record<PayMethod, string>>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 图片加载状态：false=加载中/失败，true=已加载 */
  const [imgLoaded, setImgLoaded] = useState(false);

  // ===== 打开时按需预加载所有支付方式的图片 data URL =====
  // 为什么用 data URL 而不是 convertFileSrc？
  // 1. data URL 是浏览器原生支持的，不依赖 Tauri assetProtocol 配置
  // 2. 收款码很小（~150KB），base64 编码后 ~200KB 完全 OK
  // 3. 一次拉两个缓存起来，切换 method 时不闪烁
  // 4. 不存在"明明文件在但显示不出来"的诡异问题
  //
  // **关键 bug 修复**：
  // 之前依赖里放了 `dataUrls`，导致 setDataUrls 后 effect 重跑 → 重置 imgLoaded=false。
  // 但 `<img src>` 引用没变，浏览器**不会重新触发 onLoad** → spinner 永远转，图片永远不显示。
  // 表现：第一次打开"微信"tab 转圈卡死；切到"支付宝"再切回又正常（因为新 src 触发 onLoad）。
  // 修复：把 dataUrls 缓存用 useRef 引用，effect 依赖只剩 [open]，只跑一次。
  const dataUrlsRef = useRef<Partial<Record<PayMethod, string>>>({});
  const requestIdRef = useRef(0); // 防止旧的 invoke 回调污染新 open

  useEffect(() => {
    if (!open) return;
    // 每次 open 自增 requestId —— 旧的 invoke 完成后调用 setState 时会被新值覆盖，避免幽灵
    const myReqId = ++requestIdRef.current;
    setError(null);

    // 已经全部缓存 → 直接走切换 method 的逻辑（method effect 会重置 imgLoaded）
    const missing = METHODS.filter((m) => !dataUrlsRef.current[m.id]);
    if (missing.length === 0) return;

    setLoading(true);
    (async () => {
      try {
        const results = await Promise.all(
          missing.map(async (m) => {
            const url = await invoke<string>("get_resource_data_url", {
              name: m.resource,
            });
            return [m.id, url] as const;
          }),
        );
        // 校验：用户可能已经关掉再打开了新一次，这个回调可能已过期
        if (myReqId !== requestIdRef.current) return;
        // 关键：先更新 ref（同步、立即），再 setState
        // 这样 effect 重跑（理论上不会，但保险）时 ref 已是最新值
        const next = { ...dataUrlsRef.current };
        for (const [id, url] of results) {
          next[id] = url;
        }
        dataUrlsRef.current = next;
        setDataUrls(next);
      } catch (e) {
        if (myReqId !== requestIdRef.current) return;
        setError(toMessage(e));
      } finally {
        if (myReqId === requestIdRef.current) {
          setLoading(false);
        }
      }
    })();
    // 依赖只剩 [open]：打开时只跑一次，不会因 dataUrls 变化重跑
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // ===== Esc 关闭 =====
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);

  // ===== 切换 method 时重置图片加载态 =====
  useEffect(() => {
    setImgLoaded(false);
  }, [method]);

  if (!open) return null;

  const current = METHODS.find((m) => m.id === method)!;
  const currentUrl = dataUrls[method];
  const imgSrc = currentUrl ?? "";

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center px-4"
      style={{
        backgroundColor: "rgba(0, 0, 0, 0.45)",
        backdropFilter: "blur(6px)",
        WebkitBackdropFilter: "blur(6px)",
      }}
      onClick={onClose}
    >
      <div
        className="animate-sheet-in relative flex w-[400px] max-w-[92vw] flex-col overflow-hidden rounded-2xl"
        style={{
          backgroundColor: "var(--bg-primary)",
          color: "var(--text-primary)",
          boxShadow:
            "0 24px 64px rgba(0,0,0,0.35), 0 0 0 1px rgba(255,255,255,0.06)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ===== 头部 ===== */}
        <div
          className="relative flex items-center justify-between px-5 pb-2 pt-4"
          style={{ borderBottom: "1px solid var(--border-subtle, rgba(0,0,0,0.06))" }}
        >
          <div>
            <div className="text-base font-semibold">支持作者</div>
            <div
              className="mt-0.5 text-2xs"
              style={{ color: "var(--text-tertiary, rgba(0,0,0,0.5))" }}
            >
              如果这个工具对你有帮助，欢迎请作者喝杯咖啡 ☕
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-hover"
            style={{
              backgroundColor: "transparent",
              color: "var(--text-tertiary, rgba(0,0,0,0.5))",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor =
                "var(--hover, rgba(0,0,0,0.08))";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "transparent";
            }}
          >
            <svg
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
            >
              <path d="M3 3l10 10M13 3L3 13" />
            </svg>
          </button>
        </div>

        {/* ===== 支付方式 Tabs ===== */}
        <div
          className="flex gap-1.5 px-5 pb-3 pt-3"
          style={{ borderBottom: "1px solid var(--border-subtle, rgba(0,0,0,0.06))" }}
        >
          {METHODS.map((m) => {
            const active = m.id === method;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setMethod(m.id)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-base"
                style={{
                  backgroundColor: active ? m.accent : "var(--bg-tertiary, rgba(0,0,0,0.04))",
                  color: active ? "#fff" : "var(--text-secondary)",
                  boxShadow: active
                    ? `0 4px 12px ${m.accent}40, inset 0 1px 0 rgba(255,255,255,0.15)`
                    : "none",
                }}
                onMouseEnter={(e) => {
                  if (!active) {
                    e.currentTarget.style.backgroundColor = m.accentSoft;
                  }
                }}
                onMouseLeave={(e) => {
                  if (!active) {
                    e.currentTarget.style.backgroundColor =
                      "var(--bg-tertiary, rgba(0,0,0,0.04))";
                  }
                }}
              >
                <span className="text-base leading-none">{m.icon}</span>
                <span>{m.name}</span>
              </button>
            );
          })}
        </div>

        {/* ===== 收款码区 ===== */}
        <div className="flex flex-col items-center px-5 py-5">
          {error ? (
            <div
              className="flex h-64 w-64 flex-col items-center justify-center rounded-lg text-center"
              style={{
                backgroundColor: "var(--bg-tertiary, rgba(0,0,0,0.04))",
                color: "var(--system-red, #ff3b30)",
              }}
            >
              <div className="mb-2 text-3xl">⚠️</div>
              <div className="text-xs">{error}</div>
            </div>
          ) : !currentUrl || loading ? (
            <div
              className="flex h-64 w-64 items-center justify-center rounded-lg"
              style={{ backgroundColor: "var(--bg-tertiary, rgba(0,0,0,0.04))" }}
            >
              <div
                className="text-xs"
                style={{ color: "var(--text-tertiary, rgba(0,0,0,0.5))" }}
              >
                加载中…
              </div>
            </div>
          ) : (
            <div
              key={method}
              className="animate-content-fade relative h-64 w-64 overflow-hidden rounded-lg"
              style={{
                backgroundColor: "#fff",
                boxShadow:
                  "0 8px 24px rgba(0,0,0,0.12), inset 0 0 0 1px rgba(0,0,0,0.05)",
              }}
            >
              {!imgLoaded && (
                <div
                  className="absolute inset-0 flex items-center justify-center"
                  style={{ color: "var(--text-tertiary, rgba(0,0,0,0.4))" }}
                >
                  <div
                    className="h-6 w-6 animate-spin rounded-full border-2"
                    style={{
                      borderColor:
                        "var(--bg-quaternary, rgba(0,0,0,0.1))",
                      borderTopColor: current.accent,
                    }}
                  />
                </div>
              )}
              <img
                src={imgSrc}
                alt={`${current.name} 收款码`}
                draggable={false}
                onLoad={() => setImgLoaded(true)}
                onError={() => {
                  setError("图片加载失败（请确认资源文件存在）");
                  setImgLoaded(true);
                }}
                className="h-full w-full object-contain transition-opacity duration-200"
                style={{ opacity: imgLoaded ? 1 : 0 }}
              />
            </div>
          )}

          <div
            className="mt-4 text-center text-xs leading-relaxed"
            style={{ color: "var(--text-tertiary, rgba(0,0,0,0.5))" }}
          >
            {current.hint}
          </div>
        </div>

        {/* ===== 底部 footer ===== */}
        <div
          className="px-5 pb-4 pt-1 text-center"
          style={{ borderTop: "1px solid var(--border-subtle, rgba(0,0,0,0.06))" }}
        >
          <div
            className="text-2xs leading-relaxed"
            style={{ color: "var(--text-tertiary, rgba(0,0,0,0.45))" }}
          >
            感谢每一份支持 ❤️
            <br />
            这会激励我持续更新和打磨这个工具
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * AboutSettings - 关于页面
 *
 * - 应用图标（不再跳转 017328.xyz，点击仅展示大图）
 * - 应用版本
 * - 技术栈
 * - 联系作者：邮箱一键复制
 * - 支持作者：弹窗展示微信/支付宝收款码
 * - 致谢（"Producted By XuRunBo" 用渐变 + 动效做点缀）
 */
import { getVersion } from "@tauri-apps/api/app";
import { useEffect, useState } from "react";
import { Section, Row } from "./ui";
import { SupportAuthorDialog } from "../../components/common/SupportAuthorDialog";

const AUTHOR_EMAIL = "runbo.xu@qq.com";

export function AboutSettings() {
  const [version, setVersion] = useState("0.1.0");
  const [copyState, setCopyState] = useState<"idle" | "copying" | "copied" | "failed">("idle");
  const [supportOpen, setSupportOpen] = useState(false);
  const appName = "Apps";

  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch(() => {});
  }, []);

  /** 一键复制邮箱到剪贴板 */
  const handleCopyEmail = async () => {
    setCopyState("copying");
    try {
      // 退到浏览器 API（Tauri clipboard plugin 不一定装了）
      await navigator.clipboard.writeText(AUTHOR_EMAIL);
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 2000);
    } catch (e) {
      console.error("复制邮箱失败：", e);
      setCopyState("failed");
      setTimeout(() => setCopyState("idle"), 2000);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* 头部：图标 + 版本 */}
      <div className="flex flex-col items-center gap-3 py-6">
        <div
          className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl"
          style={{
            background: "linear-gradient(135deg, #4a9eff 0%, #0066cc 100%)",
            boxShadow: "0 8px 24px rgba(0, 102, 204, 0.3)",
          }}
        >
          <span className="text-3xl font-bold text-white">
            {appName.charAt(0).toUpperCase()}
          </span>
        </div>
        <div
          className="text-lg font-semibold"
          style={{ color: "var(--text-primary)" }}
        >
          {appName}
        </div>
        <div
          className="text-xs"
          style={{ color: "var(--text-tertiary)" }}
        >
          macOS 风格桌面启动器 · v{version}
        </div>
      </div>

      {/* 联系作者 — 邮箱一键复制 */}
      <Section title="联系作者">
        <div
          className="rounded-md p-3"
          style={{ backgroundColor: "var(--bg-tertiary)" }}
        >
          <div
            className="mb-1 text-xs"
            style={{ color: "var(--text-tertiary)" }}
          >
            遇到问题、想提建议、或者觉得好用想告诉作者？
            <br />
            欢迎发邮件给我（已开启一键复制）：
          </div>
          <div className="mt-2 flex items-center gap-2">
            <code
              className="flex-1 truncate rounded px-2 py-1.5 font-mono text-xs"
              style={{
                backgroundColor: "var(--bg-primary)",
                color: "var(--text-primary)",
                border: "1px solid var(--border, rgba(0,0,0,0.08))",
              }}
              title={AUTHOR_EMAIL}
            >
              {AUTHOR_EMAIL}
            </code>
            <button
              type="button"
              onClick={handleCopyEmail}
              disabled={copyState === "copying"}
              className="flex shrink-0 items-center gap-1 rounded px-3 py-1.5 text-xs transition-hover disabled:opacity-50"
              style={{
                backgroundColor:
                  copyState === "copied" ? "#34C759" : "var(--system-blue)",
                color: "#fff",
                minWidth: "76px",
              }}
            >
              {copyState === "copying" ? (
                <>复制中…</>
              ) : copyState === "copied" ? (
                <>✓ 已复制</>
              ) : copyState === "failed" ? (
                <>复制失败</>
              ) : (
                <>📋 复制</>
              )}
            </button>
          </div>
        </div>
      </Section>

      {/* 支持作者 — 唤起收款码弹窗 */}
      <Section title="支持作者">
        <div
          className="rounded-md p-4"
          style={{
            background:
              "linear-gradient(135deg, rgba(255, 175, 64, 0.10) 0%, rgba(255, 95, 109, 0.10) 100%)",
            border: "1px solid var(--border-subtle, rgba(0,0,0,0.06))",
          }}
        >
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg"
              style={{
                background: "linear-gradient(135deg, #ffaf40 0%, #ff5f6d 100%)",
                boxShadow: "0 4px 12px rgba(255, 95, 109, 0.3)",
                fontSize: 20,
              }}
            >
              ☕
            </div>
            <div className="min-w-0 flex-1">
              <div
                className="text-sm font-medium"
                style={{ color: "var(--text-primary)" }}
              >
                请作者喝杯咖啡
              </div>
              <div
                className="mt-0.5 text-2xs leading-relaxed"
                style={{ color: "var(--text-tertiary)" }}
              >
                如果这个工具对你有帮助，欢迎扫码支持一下。
                <br />
                你的支持会转化为持续更新和打磨的动力 ❤️
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-base"
              style={{
                background:
                  "linear-gradient(135deg, #ffaf40 0%, #ff5f6d 100%)",
                color: "#fff",
                boxShadow:
                  "0 2px 8px rgba(255, 95, 109, 0.3), inset 0 1px 0 rgba(255,255,255,0.2)",
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.boxShadow =
                  "0 4px 14px rgba(255, 95, 109, 0.45), inset 0 1px 0 rgba(255,255,255,0.25)";
                e.currentTarget.style.transform = "translateY(-1px)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.boxShadow =
                  "0 2px 8px rgba(255, 95, 109, 0.3), inset 0 1px 0 rgba(255,255,255,0.2)";
                e.currentTarget.style.transform = "translateY(0)";
              }}
            >
              <span>支持作者</span>
              <svg
                viewBox="0 0 16 16"
                width="11"
                height="11"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 3l5 5-5 5" />
              </svg>
            </button>
          </div>
        </div>
      </Section>

      {/* 技术栈 */}
      <Section title="技术栈">
        <Row label="前端">
          <span
            className="text-xs"
            style={{ color: "var(--text-tertiary)" }}
          >
            React 19 · TypeScript · Tailwind CSS · Zustand
          </span>
        </Row>
        <Row label="后端">
          <span
            className="text-xs"
            style={{ color: "var(--text-tertiary)" }}
          >
            Rust · Tauri 2.0 · SQLite
          </span>
        </Row>
        <Row label="平台">
          <span
            className="text-xs"
            style={{ color: "var(--text-tertiary)" }}
          >
            Windows 10/11
          </span>
        </Row>
      </Section>

      <Section title="信息">
        <Row label="包标识符">
          <span
            className="font-mono text-xs"
            style={{ color: "var(--text-tertiary)" }}
          >
            com.apps.launcher
          </span>
        </Row>
        <Row label="许可协议">
          <span
            className="text-xs"
            style={{ color: "var(--text-tertiary)" }}
          >
            MIT
          </span>
        </Row>
      </Section>

      {/* 致谢 — 渐变 + 微动效 + 装饰条点缀 */}
      <div className="flex flex-col items-center gap-2 pt-2">
        <div
          className="flex items-center gap-2 text-2xs"
          style={{ color: "var(--text-tertiary)" }}
        >
          <span
            className="h-px w-8"
            style={{
              background:
                "linear-gradient(90deg, transparent 0%, var(--text-tertiary, rgba(0,0,0,0.3)) 100%)",
            }}
          />
          <span>Made with ❤️ · Powered by Tauri</span>
          <span
            className="h-px w-8"
            style={{
              background:
                "linear-gradient(90deg, var(--text-tertiary, rgba(0,0,0,0.3)) 0%, transparent 100%)",
            }}
          />
        </div>

        {/* "Producted By XuRunBo" — 渐变 + 背景流动动效 */}
        <div
          className="producted-by-text relative select-none px-2 py-1 text-2xs font-semibold tracking-[0.2em]"
          style={{
            background:
              "linear-gradient(90deg, #4a9eff 0%, #b06bff 25%, #ff5f9e 50%, #ffaf40 75%, #4a9eff 100%)",
            backgroundSize: "200% 100%",
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            WebkitTextFillColor: "transparent",
            color: "transparent",
            filter: "drop-shadow(0 1px 2px rgba(0,0,0,0.08))",
            animation: "producted-flow 6s linear infinite",
          }}
        >
          Producted By XuRunBo
        </div>
      </div>

      {/* 支持作者弹窗 */}
      <SupportAuthorDialog
        open={supportOpen}
        onClose={() => setSupportOpen(false)}
      />
    </div>
  );
}

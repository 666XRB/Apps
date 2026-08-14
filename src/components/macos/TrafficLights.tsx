/**
 * TrafficLights - macOS 风格窗口控制按钮
 *
 * 3 个 12px 圆点：红（关闭）/ 黄（最小化）/ 绿（最大化）
 * hover 时显示图标；点击时调用对应 Tauri window API
 */
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";

type IconKind = "close" | "min" | "max";

interface ButtonProps {
  color: string;
  hoverBg: string;
  hoverColor: string;
  icon: IconKind;
  onClick: () => void;
  ariaLabel: string;
}

function TrafficButton({
  color,
  hoverBg,
  hoverColor,
  icon,
  onClick,
  ariaLabel,
}: ButtonProps) {
  const [hovered, setHovered] = useState(false);

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onMouseDown={(e) => e.stopPropagation()}
      className="group relative flex h-4 w-4 items-center justify-center rounded-full transition-colors duration-150"
      style={{
        backgroundColor: color,
      }}
    >
      {hovered && (
        <svg
          viewBox="0 0 12 12"
          className="h-2.5 w-2.5"
          style={{ color: hoverColor }}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        >
          {icon === "close" && (
            <path d="M3 3 L9 9 M9 3 L3 9" />
          )}
          {icon === "min" && <path d="M3 6 L9 6" />}
          {icon === "max" && <path d="M2.5 6 L9.5 6 M6 2.5 L6 9.5" />}
        </svg>
      )}
      {/* 视觉提示：hover 时给一个更亮的环 */}
      {hovered && (
        <span
          className="absolute inset-0 rounded-full"
          style={{ backgroundColor: hoverBg, mixBlendMode: "multiply" }}
        />
      )}
    </button>
  );
}

export function TrafficLights() {
  const [isMaximized, setIsMaximized] = useState(false);
  const appWindow = getCurrentWindow();

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    appWindow
      .onResized(() => {
        appWindow.isMaximized().then(setIsMaximized);
      })
      .then((u) => {
        unlisten = u;
      });
    appWindow.isMaximized().then(setIsMaximized);
    return () => {
      unlisten?.();
    };
  }, [appWindow]);

  const handleClose = async () => {
    await appWindow.close();
  };
  const handleMinimize = async () => {
    await appWindow.minimize();
  };
  const handleMaximize = async () => {
    if (isMaximized) {
      await appWindow.unmaximize();
    } else {
      await appWindow.maximize();
    }
  };

  return (
    <div
      data-no-drag="true"
      onMouseDown={(e) => e.stopPropagation()}
      className="no-drag flex items-center gap-2.5 pl-3"
    >
      <TrafficButton
        color="var(--traffic-close)"
        hoverBg="rgba(255, 95, 87, 0.3)"
        hoverColor="rgba(0, 0, 0, 0.6)"
        icon="close"
        onClick={handleClose}
        ariaLabel="关闭"
      />
      <TrafficButton
        color="var(--traffic-min)"
        hoverBg="rgba(255, 189, 46, 0.3)"
        hoverColor="rgba(0, 0, 0, 0.6)"
        icon="min"
        onClick={handleMinimize}
        ariaLabel="最小化"
      />
      <TrafficButton
        color="var(--traffic-max)"
        hoverBg="rgba(40, 200, 64, 0.3)"
        hoverColor="rgba(0, 0, 0, 0.6)"
        icon="max"
        onClick={handleMaximize}
        ariaLabel={isMaximized ? "还原" : "最大化"}
      />
    </div>
  );
}

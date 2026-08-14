/**
 * 内置类型图标（SVG 字符串）
 *
 * 当 extract_icon 失败时（路径不存在、.lnk 解析失败、网络 URL 等）
 * 按 AppItem.type 给出合理兜底。
 *
 * 设计原则：
 * 1. 全部用 SVG 字符串 → 矢量、无外部依赖
 * 2. 颜色风格偏 macOS Sonoma+ 调色
 * 3. 文件后缀单独映射：PDF/Word/Excel/PPT/Code/Image/Video/Audio...
 */
import type { AppItem } from "../types/app-item";

// 用 data URL 包装单个 SVG 字符串
const toDataUrl = (svg: string) =>
  "data:image/svg+xml;utf8," + encodeURIComponent(svg);

// =============================================================
// 通用类型兜底图标（按 AppItem.type 兜底）
// =============================================================
export const FALLBACK_ICONS: Record<AppItem["type"], string> = {
  // 应用程序：模拟 macOS Launchpad 蓝紫渐变
  application: toDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#4A9EFF"/>
          <stop offset="1" stop-color="#0066CC"/>
        </linearGradient>
      </defs>
      <rect x="6" y="6" width="52" height="52" rx="12" fill="url(#g)"/>
      <path d="M22 22h20v3H22zM22 29h20v3H22zM22 36h14v3H22z" fill="#fff" opacity="0.95"/>
    </svg>`,
  ),

  // 文件夹：macOS Sonoma 蓝色渐变 + 高光
  folder: toDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <defs>
        <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#8FD1FF"/>
          <stop offset="1" stop-color="#3A8DDE"/>
        </linearGradient>
        <linearGradient id="g2" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#5AB1F0"/>
          <stop offset="1" stop-color="#1E78C8"/>
        </linearGradient>
      </defs>
      <!-- 后层（暗）-->
      <path d="M6 22a3 3 0 0 1 3-3h13l4 4h29a3 3 0 0 1 3 3v22a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V22z" fill="url(#g2)"/>
      <!-- 前层（亮） -->
      <path d="M6 26a3 3 0 0 1 3-3h46a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3V26z" fill="url(#g1)"/>
      <!-- 高光 -->
      <path d="M9 24h46v2H9z" fill="#fff" opacity="0.35"/>
    </svg>`,
  ),

  // 网址：地球图标
  url: toDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#5AC8FA"/>
          <stop offset="1" stop-color="#007AFF"/>
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="24" fill="url(#g)"/>
      <ellipse cx="32" cy="32" rx="10" ry="24" fill="none" stroke="#fff" stroke-width="2.5" opacity="0.9"/>
      <line x1="8" y1="32" x2="56" y2="32" stroke="#fff" stroke-width="2.5" opacity="0.9"/>
      <path d="M32 8 Q44 32 32 56 Q20 32 32 8" fill="none" stroke="#fff" stroke-width="1.5" opacity="0.5"/>
    </svg>`,
  ),

  // 普通文件：白底带折角（适用于未知后缀）
  file: toDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#F5F5F7" stroke="#B8B8C0" stroke-width="1.5"/>
      <path d="M40 8v14h14" fill="none" stroke="#B8B8C0" stroke-width="1.5"/>
      <path d="M22 30h20M22 36h20M22 42h12" stroke="#8E8E93" stroke-width="2" stroke-linecap="round"/>
    </svg>`,
  ),

  // UWP：Windows UWP 平台特色
  uwp: toDataUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
      <rect x="6" y="6" width="52" height="52" rx="6" fill="#0078D4"/>
      <g fill="#fff">
        <rect x="14" y="14" width="14" height="14" rx="1"/>
        <rect x="36" y="14" width="14" height="14" rx="1"/>
        <rect x="14" y="36" width="14" height="14" rx="1"/>
        <rect x="36" y="36" width="14" height="14" rx="1"/>
      </g>
    </svg>`,
  ),
};

// =============================================================
// 文件后缀 → 专属图标（覆盖通用 file 图标）
// =============================================================
const FILE_TYPE_ICONS_RAW: Record<string, string> = {
  // ---- 文本 ----
  txt: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#FFFFFF" stroke="#C7C7CC" stroke-width="1.5"/>
    <path d="M40 8v14h14" fill="none" stroke="#C7C7CC" stroke-width="1.5"/>
    <path d="M18 30h28M18 36h28M18 42h22M18 48h16" stroke="#3C3C43" stroke-width="1.8" stroke-linecap="round"/>
  </svg>`,
  md: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="6" fill="#fff" stroke="#2196F3" stroke-width="2"/>
    <path d="M16 44V22l6 8 6-8v22" fill="none" stroke="#2196F3" stroke-width="3" stroke-linejoin="round"/>
    <path d="M36 26v14m0 0l-4-4m4 4l4-4" fill="none" stroke="#FF9800" stroke-width="3" stroke-linecap="round"/>
  </svg>`,
  log: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#1E1E1E"/>
    <path d="M14 20l8 6-8 6M26 32h14" stroke="#7FBA00" stroke-width="2" stroke-linecap="round" fill="none"/>
  </svg>`,

  // ---- Office ----
  doc: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#2B579A"/>
    <path d="M40 8v14h14" fill="#2B579A"/>
    <text x="32" y="46" font-size="14" font-weight="800" fill="#fff" text-anchor="middle">W</text>
  </svg>`,
  docx: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#2B579A"/>
    <path d="M40 8v14h14" fill="#2B579A"/>
    <text x="32" y="46" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">DOC</text>
  </svg>`,
  xls: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#217346"/>
    <path d="M40 8v14h14" fill="#217346"/>
    <text x="32" y="46" font-size="14" font-weight="800" fill="#fff" text-anchor="middle">X</text>
  </svg>`,
  xlsx: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#217346"/>
    <path d="M40 8v14h14" fill="#217346"/>
    <text x="32" y="46" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">XLS</text>
  </svg>`,
  ppt: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#D24726"/>
    <path d="M40 8v14h14" fill="#D24726"/>
    <text x="32" y="46" font-size="14" font-weight="800" fill="#fff" text-anchor="middle">P</text>
  </svg>`,
  pptx: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#D24726"/>
    <path d="M40 8v14h14" fill="#D24726"/>
    <text x="32" y="46" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">PPT</text>
  </svg>`,
  pdf: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#FF3B30"/>
    <path d="M40 8v14h14" fill="#FF3B30"/>
    <text x="32" y="46" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">PDF</text>
  </svg>`,

  // ---- 图片 ----
  jpg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#34C759"/>
    <circle cx="20" cy="22" r="3" fill="#FFE066"/>
    <path d="M10 50l14-14 12 12 8-6 14 12v4H10z" fill="#fff" opacity="0.9"/>
  </svg>`,
  jpeg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#34C759"/>
    <circle cx="20" cy="22" r="3" fill="#FFE066"/>
    <path d="M10 50l14-14 12 12 8-6 14 12v4H10z" fill="#fff" opacity="0.9"/>
  </svg>`,
  png: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#34C759"/>
    <circle cx="20" cy="22" r="3" fill="#FFE066"/>
    <path d="M10 50l14-14 12 12 8-6 14 12v4H10z" fill="#fff" opacity="0.9"/>
  </svg>`,
  gif: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#FF3B30"/>
    <text x="32" y="40" font-size="18" font-weight="800" fill="#fff" text-anchor="middle">GIF</text>
  </svg>`,
  webp: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#34C759"/>
    <text x="32" y="38" font-size="12" font-weight="700" fill="#fff" text-anchor="middle">WEBP</text>
  </svg>`,
  bmp: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#34C759"/>
    <text x="32" y="38" font-size="12" font-weight="700" fill="#fff" text-anchor="middle">BMP</text>
  </svg>`,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#FF9500"/>
    <text x="32" y="38" font-size="12" font-weight="700" fill="#fff" text-anchor="middle">SVG</text>
  </svg>`,
  ico: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#FF9500"/>
    <text x="32" y="38" font-size="12" font-weight="700" fill="#fff" text-anchor="middle">ICO</text>
  </svg>`,
  psd: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#31A8FF"/>
    <text x="32" y="38" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">PSD</text>
  </svg>`,
  ai: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#FF9A00"/>
    <text x="32" y="38" font-size="14" font-weight="800" fill="#fff" text-anchor="middle">Ai</text>
  </svg>`,
  fig: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#F24E1E"/>
    <circle cx="22" cy="24" r="4" fill="#fff"/>
    <circle cx="22" cy="34" r="4" fill="#fff"/>
    <circle cx="22" cy="44" r="4" fill="#fff"/>
  </svg>`,

  // ---- 视频 ----
  mp4: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="14" width="52" height="36" rx="4" fill="#5856D6"/>
    <path d="M26 24l16 8-16 8z" fill="#fff"/>
  </svg>`,
  mov: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="14" width="52" height="36" rx="4" fill="#5856D6"/>
    <path d="M26 24l16 8-16 8z" fill="#fff"/>
  </svg>`,
  avi: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="14" width="52" height="36" rx="4" fill="#5856D6"/>
    <text x="32" y="38" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">AVI</text>
  </svg>`,
  mkv: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="14" width="52" height="36" rx="4" fill="#5856D6"/>
    <text x="32" y="38" font-size="12" font-weight="800" fill="#fff" text-anchor="middle">MKV</text>
  </svg>`,
  flv: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="14" width="52" height="36" rx="4" fill="#5856D6"/>
    <text x="32" y="38" font-size="12" font-weight="800" fill="#fff" text-anchor="middle">FLV</text>
  </svg>`,
  wmv: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="14" width="52" height="36" rx="4" fill="#5856D6"/>
    <text x="32" y="38" font-size="11" font-weight="800" fill="#fff" text-anchor="middle">WMV</text>
  </svg>`,

  // ---- 音频 ----
  mp3: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="14" width="52" height="36" rx="4" fill="#FF2D55"/>
    <circle cx="22" cy="32" r="4" fill="#fff"/>
    <circle cx="42" cy="32" r="4" fill="#fff"/>
    <path d="M22 32V20h12v8" fill="none" stroke="#fff" stroke-width="2.5"/>
  </svg>`,
  wav: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="14" width="52" height="36" rx="4" fill="#FF2D55"/>
    <text x="32" y="38" font-size="12" font-weight="800" fill="#fff" text-anchor="middle">WAV</text>
  </svg>`,
  flac: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="14" width="52" height="36" rx="4" fill="#FF2D55"/>
    <text x="32" y="38" font-size="11" font-weight="800" fill="#fff" text-anchor="middle">FLAC</text>
  </svg>`,
  aac: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="14" width="52" height="36" rx="4" fill="#FF2D55"/>
    <text x="32" y="38" font-size="12" font-weight="800" fill="#fff" text-anchor="middle">AAC</text>
  </svg>`,
  ogg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="14" width="52" height="36" rx="4" fill="#FF2D55"/>
    <text x="32" y="38" font-size="12" font-weight="800" fill="#fff" text-anchor="middle">OGG</text>
  </svg>`,

  // ---- 压缩包 ----
  zip: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#FF9500"/>
    <path d="M40 8v14h14" fill="#FF9500"/>
    <g fill="#fff">
      <rect x="28" y="28" width="3" height="3"/><rect x="32" y="28" width="3" height="3"/>
      <rect x="28" y="32" width="3" height="3"/><rect x="32" y="32" width="3" height="3"/>
      <rect x="28" y="36" width="3" height="3"/><rect x="32" y="36" width="3" height="3"/>
      <rect x="28" y="40" width="3" height="3"/><rect x="32" y="40" width="3" height="3"/>
    </g>
  </svg>`,
  rar: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#FF9500"/>
    <path d="M40 8v14h14" fill="#FF9500"/>
    <text x="32" y="46" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">RAR</text>
  </svg>`,
  "7z": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#FF9500"/>
    <path d="M40 8v14h14" fill="#FF9500"/>
    <text x="32" y="46" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">7Z</text>
  </svg>`,
  tar: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#FF9500"/>
    <path d="M40 8v14h14" fill="#FF9500"/>
    <text x="32" y="46" font-size="12" font-weight="800" fill="#fff" text-anchor="middle">TAR</text>
  </svg>`,
  gz: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#FF9500"/>
    <path d="M40 8v14h14" fill="#FF9500"/>
    <text x="32" y="46" font-size="12" font-weight="800" fill="#fff" text-anchor="middle">GZ</text>
  </svg>`,
  iso: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <path d="M14 8h26l14 14v34a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4V12a4 4 0 0 1 4-4z" fill="#FF9500"/>
    <path d="M40 8v14h14" fill="#FF9500"/>
    <text x="32" y="46" font-size="11" font-weight="800" fill="#fff" text-anchor="middle">ISO</text>
  </svg>`,

  // ---- 代码 ----
  js: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#F7DF1E"/>
    <path d="M22 42c0 3 2 5 5 5s5-2 5-5V26h-3v16c0 1.5-1 2-2 2s-2-.5-2-2H22z" fill="#000"/>
    <path d="M40 26h-3v21h3c4 0 7-2 7-7v-7c0-5-3-7-7-7zm0 4c2 0 4 1 4 4v6c0 3-2 4-4 4V30z" fill="#000"/>
  </svg>`,
  mjs: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#F7DF1E"/>
    <text x="32" y="38" font-size="12" font-weight="800" fill="#000" text-anchor="middle">MJS</text>
  </svg>`,
  ts: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#3178C6"/>
    <text x="32" y="38" font-size="14" font-weight="800" fill="#fff" text-anchor="middle">TS</text>
  </svg>`,
  tsx: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#3178C6"/>
    <text x="32" y="38" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">TSX</text>
  </svg>`,
  jsx: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#F7DF1E"/>
    <text x="32" y="38" font-size="13" font-weight="800" fill="#000" text-anchor="middle">JSX</text>
  </svg>`,
  rs: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#000"/>
    <text x="32" y="38" font-size="14" font-weight="800" fill="#DEA584" text-anchor="middle">RS</text>
  </svg>`,
  py: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#3776AB"/>
    <text x="32" y="38" font-size="14" font-weight="800" fill="#FFD43B" text-anchor="middle">PY</text>
  </svg>`,
  java: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#E76F00"/>
    <text x="32" y="38" font-size="12" font-weight="800" fill="#fff" text-anchor="middle">JAVA</text>
  </svg>`,
  cpp: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#00599C"/>
    <text x="32" y="38" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">C++</text>
  </svg>`,
  cs: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#239120"/>
    <text x="32" y="38" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">C#</text>
  </svg>`,
  go: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#00ADD8"/>
    <text x="32" y="38" font-size="14" font-weight="800" fill="#fff" text-anchor="middle">GO</text>
  </svg>`,
  rb: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#CC342D"/>
    <text x="32" y="38" font-size="14" font-weight="800" fill="#fff" text-anchor="middle">RB</text>
  </svg>`,
  php: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#777BB4"/>
    <text x="32" y="38" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">PHP</text>
  </svg>`,
  sh: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#4EAA25"/>
    <text x="32" y="38" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">SH</text>
  </svg>`,
  vue: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#fff" stroke="#41B883" stroke-width="2"/>
    <path d="M14 18h8l10 16 10-16h8L32 50z" fill="#41B883"/>
    <path d="M22 18h6l4 6 4-6h6L32 32z" fill="#35495E"/>
  </svg>`,
  html: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#E34F26"/>
    <text x="32" y="38" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">HTML</text>
  </svg>`,
  css: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#1572B6"/>
    <text x="32" y="38" font-size="14" font-weight="800" fill="#fff" text-anchor="middle">CSS</text>
  </svg>`,
  json: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#292929"/>
    <text x="32" y="38" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">JSON</text>
  </svg>`,
  xml: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#FF6600"/>
    <text x="32" y="38" font-size="13" font-weight="800" fill="#fff" text-anchor="middle">XML</text>
  </svg>`,
  yaml: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="10" width="52" height="44" rx="4" fill="#CB171E"/>
    <text x="32" y="38" font-size="12" font-weight="800" fill="#fff" text-anchor="middle">YAML</text>
  </svg>`,

  // ---- 数据库 ----
  sql: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <ellipse cx="32" cy="16" rx="20" ry="6" fill="#00758F"/>
    <path d="M12 16v32c0 3 9 6 20 6s20-3 20-6V16" fill="#00758F" opacity="0.85"/>
    <ellipse cx="32" cy="16" rx="20" ry="6" fill="none" stroke="#005A6F" stroke-width="2"/>
    <ellipse cx="32" cy="32" rx="20" ry="6" fill="none" stroke="#005A6F" stroke-width="1.5" opacity="0.7"/>
  </svg>`,
  db: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <ellipse cx="32" cy="16" rx="20" ry="6" fill="#00758F"/>
    <path d="M12 16v32c0 3 9 6 20 6s20-3 20-6V16" fill="#00758F" opacity="0.85"/>
    <text x="32" y="40" font-size="12" font-weight="800" fill="#fff" text-anchor="middle">DB</text>
  </svg>`,

  // ---- 可执行 ----
  exe: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="6" width="52" height="52" rx="10" fill="#4A9EFF"/>
    <text x="32" y="40" font-size="20" font-weight="800" fill="#fff" text-anchor="middle">EXE</text>
  </svg>`,
  msi: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="6" width="52" height="52" rx="10" fill="#5AC8FA"/>
    <text x="32" y="40" font-size="16" font-weight="800" fill="#fff" text-anchor="middle">MSI</text>
  </svg>`,
  bat: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="6" y="6" width="52" height="52" rx="10" fill="#1E1E1E"/>
    <text x="32" y="40" font-size="16" font-weight="800" fill="#7FBA00" text-anchor="middle">BAT</text>
  </svg>`,
};

// 转成 data URL 映射
export const FILE_TYPE_ICONS: Record<string, string> = Object.fromEntries(
  Object.entries(FILE_TYPE_ICONS_RAW).map(([k, v]) => [k, toDataUrl(v)]),
);

/**
 * 获取一个项目最合适的图标
 * 优先级：item.iconData > 后缀匹配 > 类型通用兜底
 */
export function getItemIcon(item: AppItem): string {
  // 1. 用户上传/提取的图标
  if (item.iconData) return item.iconData;
  if (item.iconPath && item.iconPath.startsWith("data:")) return item.iconPath;

  // 2. 按后缀匹配特殊文件类型
  if (item.type === "file" && item.path) {
    const ext = item.path.toLowerCase().split(".").pop() ?? "";
    if (FILE_TYPE_ICONS[ext]) return FILE_TYPE_ICONS[ext];
  }

  // 3. 类型通用兜底
  return FALLBACK_ICONS[item.type] ?? FALLBACK_ICONS.application;
}

//! 图标提取服务
//!
//! Windows 平台：使用 `SHGetFileInfoW` + `IImageList` 提取与文件关联的真实图标。
//! 这是 Windows 资源管理器自身用的方式，对 .exe / .lnk / 文件关联 / 文件夹都有效。
//!
//! 其他平台：返回占位错误。
//!
//! 工作流程：
//! 1. 计算 cache key（基于路径 + 修改时间）
//! 2. 命中缓存则直接返回 base64 PNG
//! 3. 未命中：调用 SHGetFileInfoW 获取 HICON，再转为 PNG
//! 4. 写入缓存

use crate::error::{AppError, AppResult};
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use sha2::{Digest, Sha256};
use std::path::Path;

pub struct IconExtractor {
    cache_dir: std::path::PathBuf,
}

impl IconExtractor {
    pub fn new(cache_dir: std::path::PathBuf) -> Self {
        Self { cache_dir }
    }

    /// 提取并缓存图标，返回 base64 PNG data URL
    ///
    /// `force = true` 时跳过缓存强制重提取
    pub async fn extract(&self, file_path: &str, force: bool) -> AppResult<String> {
        // 1. 计算 cache key
        let key = self.compute_cache_key(file_path)?;
        let cache_path = self.cache_dir.join(format!("{}.png", key));

        // 2. 命中缓存（除非强制刷新）
        if !force && cache_path.exists() {
            let bytes = tokio::fs::read(&cache_path).await?;
            return Ok(format!("data:image/png;base64,{}", B64.encode(&bytes)));
        }

        // 3. 提取（在阻塞线程池中执行 Windows API 调用）
        let file_path_owned = file_path.to_string();
        let png_bytes = tokio::task::spawn_blocking(move || extract_icon_blocking(&file_path_owned))
            .await
            .map_err(|e| AppError::Other(format!("图标提取任务失败: {}", e)))??;

        // 4. 写入缓存
        let _ = tokio::fs::create_dir_all(&self.cache_dir).await;
        let _ = tokio::fs::write(&cache_path, &png_bytes).await;

        Ok(format!("data:image/png;base64,{}", B64.encode(&png_bytes)))
    }

    fn compute_cache_key(&self, file_path: &str) -> AppResult<String> {
        let metadata = std::fs::metadata(file_path)
            .map_err(|e| AppError::Other(format!("无法读取文件元信息: {}", e)))?;
        let modified = metadata
            .modified()
            .map_err(|e| AppError::Other(format!("无法读取修改时间: {}", e)))?;
        let input = format!("{}-{:?}", file_path, modified);

        let mut hasher = Sha256::new();
        hasher.update(input.as_bytes());
        Ok(format!("{:x}", hasher.finalize()))
    }
}

// ============================================================
// Windows 实现
// ============================================================

#[cfg(target_os = "windows")]
fn extract_icon_blocking(file_path: &str) -> AppResult<Vec<u8>> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::FILE_ATTRIBUTE_NORMAL;
    use windows::Win32::UI::Shell::{
        SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON, SHGFI_SMALLICON,
        SHGFI_USEFILEATTRIBUTES,
    };
    use windows::Win32::UI::WindowsAndMessaging::DestroyIcon;

    // 如果路径不存在，对 .exe / .lnk 仍然可以拿到关联图标
    // 用 SHGFI_USEFILEATTRIBUTES 让 SHGetFileInfoW 不需要文件存在
    let path_w: Vec<u16> = file_path
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();

    // SHFILEINFOW 没有 Default 实现，用 zeroed 初始化
    let mut info = unsafe { std::mem::zeroed::<SHFILEINFOW>() };

    unsafe {
        let result = SHGetFileInfoW(
            PCWSTR(path_w.as_ptr()),
            FILE_ATTRIBUTE_NORMAL,
            Some(&mut info),
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON | SHGFI_USEFILEATTRIBUTES,
        );

        if result == 0 || info.hIcon.is_invalid() {
            // 大图标失败，尝试小图标
            let result_small = SHGetFileInfoW(
                PCWSTR(path_w.as_ptr()),
                FILE_ATTRIBUTE_NORMAL,
                Some(&mut info),
                std::mem::size_of::<SHFILEINFOW>() as u32,
                SHGFI_ICON | SHGFI_SMALLICON | SHGFI_USEFILEATTRIBUTES,
            );
            if result_small == 0 || info.hIcon.is_invalid() {
                return Err(AppError::Other(format!(
                    "无法提取图标: {}（SHGetFileInfoW 返回 0）",
                    file_path
                )));
            }
        }

        let hicon = info.hIcon;
        let png = hicon_to_png(hicon);
        let _ = DestroyIcon(hicon);
        png
    }
}

#[cfg(target_os = "windows")]
unsafe fn hicon_to_png(
    hicon: windows::Win32::UI::WindowsAndMessaging::HICON,
) -> AppResult<Vec<u8>> {
    use windows::Win32::Graphics::Gdi::{
        CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject, GetDC, GetDIBits,
        ReleaseDC, SelectObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        DrawIconEx, GetIconInfo, DI_NORMAL, ICONINFO,
    };

    // 1. 获取 HICON 信息
    let mut iconinfo = std::mem::zeroed::<ICONINFO>();
    if GetIconInfo(hicon, &mut iconinfo).is_err() {
        return Err(AppError::Other("GetIconInfo 失败".into()));
    }

    // 2. 准备离屏 DC
    let screen_dc = GetDC(None);
    if screen_dc.is_invalid() {
        let _ = DeleteObject(iconinfo.hbmColor);
        let _ = DeleteObject(iconinfo.hbmMask);
        return Err(AppError::Other("GetDC 失败".into()));
    }
    let mem_dc = CreateCompatibleDC(screen_dc);
    if mem_dc.is_invalid() {
        let _ = ReleaseDC(None, screen_dc);
        let _ = DeleteObject(iconinfo.hbmColor);
        let _ = DeleteObject(iconinfo.hbmMask);
        return Err(AppError::Other("CreateCompatibleDC 失败".into()));
    }

    let size = 64i32;
    let bitmap = CreateCompatibleBitmap(screen_dc, size, size);
    if bitmap.is_invalid() {
        let _ = DeleteDC(mem_dc);
        let _ = ReleaseDC(None, screen_dc);
        let _ = DeleteObject(iconinfo.hbmColor);
        let _ = DeleteObject(iconinfo.hbmMask);
        return Err(AppError::Other("CreateCompatibleBitmap 失败".into()));
    }
    let old = SelectObject(mem_dc, bitmap);

    // 3. 用 DrawIconEx 把图标绘制到 mem_dc（关键步骤）
    let drawn = DrawIconEx(mem_dc, 0, 0, hicon, size, size, 0, None, DI_NORMAL).is_ok();
    if !drawn {
        let _ = SelectObject(mem_dc, old);
        let _ = DeleteObject(bitmap);
        let _ = DeleteDC(mem_dc);
        let _ = ReleaseDC(None, screen_dc);
        let _ = DeleteObject(iconinfo.hbmColor);
        let _ = DeleteObject(iconinfo.hbmMask);
        return Err(AppError::Other("DrawIconEx 失败".into()));
    }

    // 4. 提取位图数据
    let mut bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: size,
            biHeight: -size, // top-down
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0 as u32,
            biSizeImage: 0,
            biXPelsPerMeter: 0,
            biYPelsPerMeter: 0,
            biClrUsed: 0,
            biClrImportant: 0,
        },
        bmiColors: [std::mem::zeroed(); 1],
    };

    let mut buffer: Vec<u8> = vec![0; (size * size * 4) as usize];
    let result = GetDIBits(
        mem_dc,
        bitmap,
        0,
        size as u32,
        Some(buffer.as_mut_ptr() as *mut _),
        &mut bmi,
        DIB_RGB_COLORS,
    );

    // 5. 清理
    let _ = SelectObject(mem_dc, old);
    let _ = DeleteObject(bitmap);
    let _ = DeleteDC(mem_dc);
    let _ = ReleaseDC(None, screen_dc);
    let _ = DeleteObject(iconinfo.hbmColor);
    let _ = DeleteObject(iconinfo.hbmMask);

    if result == 0 {
        return Err(AppError::Other("GetDIBits 失败".into()));
    }
    // BGR → RGB
    for chunk in buffer.chunks_exact_mut(4) {
        chunk.swap(0, 2);
    }

    // 6. 编码为 PNG
    encode_rgba_to_png(size as u32, size as u32, &buffer)
}

#[cfg(not(target_os = "windows"))]
fn extract_icon_blocking(_file_path: &str) -> AppResult<Vec<u8>> {
    Err(AppError::Other("图标提取仅支持 Windows".into()))
}

fn encode_rgba_to_png(width: u32, height: u32, rgba: &[u8]) -> AppResult<Vec<u8>> {
    use image::{ImageBuffer, ImageFormat, Rgba};
    let img = ImageBuffer::<Rgba<u8>, _>::from_raw(width, height, rgba.to_vec())
        .ok_or_else(|| AppError::Other("invalid image buffer".into()))?;
    let mut out = Vec::new();
    img.write_to(&mut std::io::Cursor::new(&mut out), ImageFormat::Png)
        .map_err(|e| AppError::Other(format!("PNG 编码失败: {}", e)))?;
    Ok(out)
}

/// 占位函数：用于确保 Path 在所有平台都使用
#[allow(dead_code)]
fn ensure_path_in_scope() {
    let _ = Path::new("");
}
